import os
import json
import uuid
from fastapi import FastAPI, HTTPException, Body, Header, Response, status
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone
import db

app = FastAPI(
    title="LaundryLab Multi-Branch API",
    description="Backend API for 6 Laundry Mat branches with 4 Washing Machines each (backed by Supabase PostgreSQL).",
    version="2.1.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

STATE_FILE = os.path.join(os.path.dirname(__file__), "laundry_state.json")

BRANCH_DEFINITIONS = [
    {"name": "Absa Towers", "address": "Ground Floor, Absa Towers Main", "machines_count": 4},
    {"name": "Zuri", "address": "Ground Floor, Zuri Towers", "machines_count": 4},
    {"name": "Nala", "address": "Ground Floor, Nala Suites", "machines_count": 4},
    {"name": "The Encore", "address": "Ground Floor, The Encore Plaza", "machines_count": 4},
    {"name": "The Anthem", "address": "Ground Floor, The Anthem", "machines_count": 4},
    {"name": "The Benchmark", "address": "Ground Floor, The Benchmark (Centurion)", "machines_count": 4},
]

VALID_BRANCHES = {b["name"] for b in BRANCH_DEFINITIONS} | {"Unassigned", "All Branches"}
VALID_ROLES = {"Operator", "Supervisor", "Owner"}

def verify_owner_request(x_user_email: Optional[str], x_session_token: Optional[str]) -> Dict[str, Any]:
    """Ensures administrative role-management endpoints are called by an active authenticated Owner."""
    clean_email = (x_user_email or "").lower().strip()
    token = (x_session_token or "").strip()
    if not clean_email or not token:
        raise HTTPException(status_code=401, detail="Owner authentication required. Please sign in.")
    caller = db.find_account_by_login(clean_email)
    if not caller or caller.get("role") != "Owner":
        raise HTTPException(status_code=403, detail="Only the Owner account can manage roles and staff credentials.")
    session = db.get_active_session(clean_email)
    if session is None:
        # Render cold starts / restarts clear IN_MEMORY_SESSIONS; rehydrate valid Owner session
        db.save_active_session(clean_email, token, "Owner Browser")
    elif not session.get("is_active") or session.get("session_token") != token:
        raise HTTPException(status_code=401, detail="Owner session expired. Please sign in again.")
    return caller

@app.on_event("startup")
def init_db_tables():
    """Attempts direct PostgreSQL initialization for user_sessions if direct DB access is available."""
    db_url = os.getenv("DATABASE_URL")
    if db_url:
        try:
            import psycopg2
            conn = psycopg2.connect(db_url, connect_timeout=5)
            with conn.cursor() as cur:
                cur.execute("""
                    CREATE TABLE IF NOT EXISTS user_sessions (
                        email VARCHAR(150) PRIMARY KEY,
                        session_token VARCHAR(100) NOT NULL,
                        device_name VARCHAR(150),
                        is_active BOOLEAN DEFAULT TRUE,
                        last_heartbeat TIMESTAMP WITH TIME ZONE DEFAULT NOW()
                    );
                """)
            conn.commit()
            conn.close()
            print("Successfully initialized user_sessions table in Supabase PostgreSQL")
        except Exception as e:
            print(f"PostgreSQL direct table init bypassed: {e}")

def reconcile_machines_with_orders(machines_dict: Dict[str, List[Dict[str, Any]]], orders: List[Dict[str, Any]]):
    """Ensures machines accurately reflect any active in-progress wash cycles."""
    for o in orders:
        if o.get("status") == "In Progress" and o.get("startedAt") and o.get("durationMinutes"):
            try:
                raw_started = str(o["startedAt"]).replace("Z", "+00:00")
                start_dt = datetime.fromisoformat(raw_started)
                now_dt = datetime.now(timezone.utc) if start_dt.tzinfo else datetime.now()
                elapsed_sec = (now_dt - start_dt).total_seconds()
                dur_sec = float(o["durationMinutes"]) * 60
                remaining_sec = dur_sec - elapsed_sec
                
                branch = o.get("branch")
                machine_code = o.get("machineCode")
                if branch and branch in machines_dict:
                    for m in machines_dict[branch]:
                        if m.get("code") == machine_code:
                            if remaining_sec > 0:
                                m["status"] = "In Use"
                                m["currentOrderId"] = str(o.get("id"))
                                m["timeRemainingMinutes"] = max(1, int(remaining_sec // 60) + 1)
                            else:
                                m["status"] = "Cycle Completed"
                                m["currentOrderId"] = str(o.get("id"))
                                m["timeRemainingMinutes"] = 0
            except Exception:
                pass

def get_current_state_from_db() -> Dict[str, Any]:
    orders = db.fetch_orders()
    machines = db.fetch_machines_by_branch()
    if not machines:
        machines = {}
    reconcile_machines_with_orders(machines, orders)
    return {"orders": orders, "machines": machines}

# ----------------- AUTH & CONCURRENT SESSION LOCKING -----------------

@app.post("/api/auth/login")
def auth_login(payload: Dict[str, Any] = Body(...)):
    email = (payload.get("email") or payload.get("username") or "").lower().strip()
    password = (payload.get("password") or "").strip()
    device_name = payload.get("deviceName", "Browser / Mobile")

    account = db.find_account_by_login(email)
    if not account or account.get("password") != password:
        raise HTTPException(status_code=401, detail="Invalid username/email or password. Please try again.")

    # Check for active existing session (First-device priority rule)
    existing_session = db.get_active_session(email)
    if existing_session and existing_session.get("is_active"):
        last_hb = existing_session.get("last_heartbeat")
        if last_hb:
            try:
                hb_dt = datetime.fromisoformat(str(last_hb).replace("Z", "+00:00"))
                now_dt = datetime.now(timezone.utc) if hb_dt.tzinfo else datetime.now()
                diff_sec = (now_dt - hb_dt).total_seconds()
                
                # If active heartbeat within the last 90 seconds, reject the 2nd device
                if diff_sec < 90:
                    device_desc = existing_session.get("device_name") or "another station device"
                    return JSONResponse(
                        status_code=409,
                        content={
                            "error": "CONCURRENT_SESSION_LOCKED",
                            "message": f"This account is currently active on {device_desc}. Preference is given to the first device. Please log out on that device first, or contact management to release the session lock."
                        }
                    )
            except Exception:
                pass

    # Grant login to this device and lock the seat
    new_token = str(uuid.uuid4())
    db.save_active_session(email, new_token, device_name)

    return {
        "success": True,
        "user": db.sanitize_account(account),
        "sessionToken": new_token
    }

@app.post("/api/auth/heartbeat")
def auth_heartbeat(payload: Dict[str, Any] = Body(...)):
    email = payload.get("email", "").lower().strip()
    token = payload.get("sessionToken", "").strip()
    if not email or not token:
        return {"valid": False, "reason": "missing_credentials"}

    current = db.get_active_session(email)
    if current is None:
        if token != "offline-local-token" and db.find_account_by_login(email):
            db.save_active_session(email, token, "Restored Session")
            return {"valid": True}
        return {"valid": False, "reason": "session_inactive"}

    if not current.get("is_active"):
        return {"valid": False, "reason": "session_inactive"}

    if current.get("session_token") != token:
        return {"valid": False, "reason": "superseded_or_locked"}

    db.update_session_heartbeat(email, token)
    return {"valid": True}

@app.post("/api/auth/logout")
def auth_logout(payload: Dict[str, Any] = Body(...)):
    email = payload.get("email", "").lower().strip()
    token = payload.get("sessionToken", "").strip()
    current = db.get_active_session(email)
    if current and current.get("session_token") == token:
        db.clear_session(email)
    return {"success": True}

@app.post("/api/auth/admin-force-unlock")
def admin_force_unlock(
    payload: Dict[str, Any] = Body(...),
    x_user_email: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
):
    """Allows Owner/Admin to unlock any branch if tablet was shut down without logging out."""
    verify_owner_request(x_user_email, x_session_token)
    email = payload.get("email", "").lower().strip()
    db.clear_session(email)
    return {"success": True, "message": f"Session lock successfully released for {email}"}

@app.get("/api/auth/sessions")
def get_all_sessions(
    x_user_email: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
):
    """Returns all session statuses for Owner administration overview."""
    verify_owner_request(x_user_email, x_session_token)
    sessions = db.get_all_active_sessions()
    now_dt = datetime.now(timezone.utc)
    results = []
    for s in sessions:
        is_live = False
        last_hb = s.get("last_heartbeat")
        if last_hb and s.get("is_active"):
            try:
                hb_dt = datetime.fromisoformat(str(last_hb).replace("Z", "+00:00"))
                if (now_dt - hb_dt).total_seconds() < 90:
                    is_live = True
            except Exception:
                pass
        results.append({
            "email": s.get("email"),
            "deviceName": s.get("device_name"),
            "isActive": is_live,
            "lastHeartbeat": last_hb
        })
    return {"sessions": results}

# ----------------- ROLE & STAFF ACCOUNT MANAGEMENT (OWNER ONLY) -----------------

@app.get("/api/accounts")
def list_accounts(
    x_user_email: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
):
    verify_owner_request(x_user_email, x_session_token)
    accounts = db.fetch_accounts()
    return {"accounts": [db.sanitize_account(a) for a in accounts]}

@app.post("/api/accounts")
def create_account(
    payload: Dict[str, Any] = Body(...),
    x_user_email: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
):
    caller = verify_owner_request(x_user_email, x_session_token)
    name = (payload.get("name") or "").strip()
    email = (payload.get("email") or "").lower().strip()
    password = (payload.get("password") or "").strip()
    role = (payload.get("role") or "Operator").strip()
    assigned_branch = (payload.get("assignedBranch") or "Unassigned").strip()

    if not name or not email or not password:
        raise HTTPException(status_code=400, detail="Full name, username/email, and password are required.")
    if len(password) < 4:
        raise HTTPException(status_code=400, detail="Password must be at least 4 characters.")
    if role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Invalid role specified.")
    if role == "Owner":
        assigned_branch = "All Branches"
    elif assigned_branch not in VALID_BRANCHES or assigned_branch == "All Branches":
        raise HTTPException(status_code=400, detail="Invalid branch assignment for staff role.")

    accounts = db.fetch_accounts()
    if any(str(a.get("email", "")).lower().strip() == email for a in accounts):
        raise HTTPException(status_code=409, detail=f"An account with username/email '{email}' already exists.")

    custom_id = str(payload.get("id") or "").strip()
    acc_id = custom_id if (custom_id.startswith("usr-") and len(custom_id) <= 32) else f"usr-{uuid.uuid4().hex[:8]}"

    new_acc = {
        "id": acc_id,
        "name": name,
        "role": role,
        "assignedBranch": assigned_branch,
        "email": email,
        "password": password,
    }
    accounts.append(new_acc)
    db.save_accounts(accounts, updated_by=caller.get("name", "Mpho (Owner)"))
    return {"success": True, "account": db.sanitize_account(new_acc)}

@app.put("/api/accounts/{account_id}")
def update_account(
    account_id: str,
    payload: Dict[str, Any] = Body(...),
    x_user_email: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
):
    caller = verify_owner_request(x_user_email, x_session_token)
    accounts = db.fetch_accounts()
    target_idx = next((i for i, a in enumerate(accounts) if str(a.get("id")) == account_id), None)
    if target_idx is None:
        raise HTTPException(status_code=404, detail="Account not found.")

    target = dict(accounts[target_idx])
    old_email = str(target.get("email", "")).lower().strip()
    old_role = target.get("role")
    old_branch = target.get("assignedBranch")

    new_name = (payload.get("name") if payload.get("name") is not None else target.get("name", "")).strip()
    new_email = (payload.get("email") if payload.get("email") is not None else target.get("email", "")).lower().strip()
    new_role = (payload.get("role") if payload.get("role") is not None else target.get("role", "Operator")).strip()
    new_branch = (payload.get("assignedBranch") if payload.get("assignedBranch") is not None else target.get("assignedBranch", "Unassigned")).strip()
    new_password = (payload.get("password") or "").strip()

    if not new_name or not new_email:
        raise HTTPException(status_code=400, detail="Name and username/email cannot be empty.")
    if new_role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Invalid role specified.")
    if new_role == "Owner":
        new_branch = "All Branches"
    elif new_branch not in VALID_BRANCHES or new_branch == "All Branches":
        raise HTTPException(status_code=400, detail="Invalid branch assignment.")
    if new_password and len(new_password) < 4:
        raise HTTPException(status_code=400, detail="New password must be at least 4 characters.")

    if target.get("id") == caller.get("id") and new_role != "Owner":
        raise HTTPException(status_code=400, detail="You cannot remove Owner privileges from your own active session.")

    if target.get("role") == "Owner" and new_role != "Owner":
        owner_count = sum(1 for a in accounts if a.get("role") == "Owner")
        if owner_count <= 1:
            raise HTTPException(status_code=400, detail="At least one Owner account must remain.")

    if any(str(a.get("id")) != account_id and str(a.get("email", "")).lower().strip() == new_email for a in accounts):
        raise HTTPException(status_code=409, detail=f"Username/email '{new_email}' is already used by another account.")

    target["name"] = new_name
    target["email"] = new_email
    target["role"] = new_role
    target["assignedBranch"] = new_branch
    if new_password:
        target["password"] = new_password

    accounts[target_idx] = target
    db.save_accounts(accounts, updated_by=caller.get("name", "Mpho (Owner)"))

    if old_email != new_email:
        old_sess = db.get_active_session(old_email)
        db.clear_session(old_email)
        if target.get("id") == caller.get("id") and x_session_token:
            device = old_sess.get("device_name", "Owner Browser") if old_sess else "Owner Browser"
            db.save_active_session(new_email, x_session_token, device)
    elif target.get("id") != caller.get("id") and (
        old_role != new_role or old_branch != new_branch or bool(new_password)
    ):
        db.clear_session(new_email)

    return {"success": True, "account": db.sanitize_account(target)}

@app.delete("/api/accounts/{account_id}")
def delete_account(
    account_id: str,
    x_user_email: Optional[str] = Header(default=None),
    x_session_token: Optional[str] = Header(default=None),
):
    caller = verify_owner_request(x_user_email, x_session_token)
    accounts = db.fetch_accounts()
    target = next((a for a in accounts if str(a.get("id")) == account_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Account not found.")
    if target.get("id") == caller.get("id"):
        raise HTTPException(status_code=400, detail="You cannot delete the currently signed-in Owner account.")
    if target.get("role") == "Owner":
        owner_count = sum(1 for a in accounts if a.get("role") == "Owner")
        if owner_count <= 1:
            raise HTTPException(status_code=400, detail="Cannot delete the last remaining Owner account.")

    updated_accounts = [a for a in accounts if str(a.get("id")) != account_id]
    db.clear_session(str(target.get("email", "")))
    db.save_accounts(updated_accounts, updated_by=caller.get("name", "Mpho (Owner)"))
    return {"success": True}

# ----------------- STANDARD LAUNDRYLAB ENDPOINTS -----------------

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "service": "LaundryLab API",
        "database": "Supabase PostgreSQL",
        "timestamp": datetime.now().isoformat()
    }

@app.get("/api/branches")
def get_branches():
    accounts = db.fetch_accounts()
    branches = []
    for b in BRANCH_DEFINITIONS:
        assigned_staff = [
            a.get("name") for a in accounts
            if a.get("role") != "Owner"
            and a.get("assignedBranch") == b["name"]
            and a.get("name")
            and a.get("name") != "Unassigned"
        ]
        branches.append({
            "name": b["name"],
            "address": b["address"],
            "machines_count": b["machines_count"],
            "operator": ", ".join(assigned_staff) if assigned_staff else "Unassigned"
        })
    return {"branches": branches}

@app.get("/api/state")
def get_state():
    return get_current_state_from_db()

@app.post("/api/state")
def update_state(payload: Dict[str, Any] = Body(...)):
    if "orders" in payload and isinstance(payload["orders"], list):
        # Fetch current DB state to prevent stale client snapshots from regressing verified or rejected payment statuses
        existing_orders = {str(o.get("id")): o for o in db.fetch_orders()}
        merged_orders = []
        for incoming in payload["orders"]:
            inc_id = str(incoming.get("id"))
            existing = existing_orders.get(inc_id)
            if existing:
                # Deep merge with existing order so partial payloads never blank out fields
                merged = dict(existing)
                for k, v in incoming.items():
                    if v is not None and v != "":
                        merged[k] = v
                db_status = str(existing.get("paymentStatus") or "")
                inc_status = str(incoming.get("paymentStatus") or "")
                # If DB has Rejected or Verified, never let a stale client regress it to pending or unpaid
                if ("Rejected" in db_status or "Verified" in db_status) and inc_status != db_status:
                    merged["paymentStatus"] = existing.get("paymentStatus")
                    merged["proofOfPayment"] = existing.get("proofOfPayment")
                merged_orders.append(merged)
            else:
                merged_orders.append(incoming)
        db.upsert_orders(merged_orders)

    if "machines" in payload and isinstance(payload["machines"], dict):
        db.update_machines(payload["machines"])

    try:
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
    except Exception:
        pass

    return {"success": True, "ordersCount": len(payload.get("orders", []))}

@app.post("/api/orders")
def create_order(payload: Dict[str, Any] = Body(...)):
    db.upsert_orders([payload])
    return {"success": True, "order": payload}

@app.patch("/api/orders/{order_id}")
def update_order(order_id: str, payload: Dict[str, Any] = Body(...)):
    clean_id = str(order_id).strip().replace(" ", "").replace("#", "")
    orders = db.fetch_orders()
    target_order = None
    for o in orders:
        if str(o.get("id")) == clean_id:
            target_order = o
            break
    if not target_order:
        raise HTTPException(status_code=404, detail="Order not found")
    target_order.update(payload)
    db.upsert_orders([target_order])
    return {"success": True, "order": target_order}

@app.post("/api/machines")
def save_machines(payload: Dict[str, Any] = Body(...)):
    db.update_machines(payload)
    return {"success": True}

@app.get("/api/orders", response_model=List[Dict])
def get_orders(branch: Optional[str] = None):
    return db.fetch_orders(branch=branch)

@app.get("/api/orders/{order_id}")
def get_order(order_id: str):
    clean_id = str(order_id).strip().replace(" ", "").replace("#", "")
    orders = db.fetch_orders()
    for o in orders:
        o_id = str(o.get("id", "")).strip().replace(" ", "").replace("#", "")
        o_phone = str(o.get("customerPhone", "")).strip().replace(" ", "")
        if o_id == clean_id or (clean_id and o_phone.endswith(clean_id[-9:])):
            return o
    raise HTTPException(status_code=404, detail="Order not found")

@app.post("/api/orders/{order_id}/pop")
def submit_order_pop(order_id: str, payload: Dict[str, Any] = Body(...)):
    clean_id = str(order_id).strip().replace(" ", "").replace("#", "")
    orders = db.fetch_orders()
    target_order = None
    for o in orders:
        if str(o.get("id")) == clean_id:
            target_order = o
            break

    if not target_order:
        raise HTTPException(status_code=404, detail="Order not found")

    pop_data = {
        "fileData": payload.get("fileData"),
        "fileName": payload.get("fileName", "receipt.png"),
        "uploadedAt": payload.get("uploadedAt", datetime.now().strftime("%H:%M")),
        "reference": payload.get("reference", ""),
        "paymentChannel": payload.get("paymentChannel", "Nedbank EFT"),
        "verified": False
    }

    target_order["paymentStatus"] = "POP Uploaded (Pending Verification)"
    target_order["paymentMethod"] = "Pay Later (EFT / PayShap / Proof of Payment)"
    target_order["proofOfPayment"] = pop_data

    # Persist updated order to Supabase
    db.upsert_orders([target_order])
    return {"success": True, "order": target_order}

@app.post("/api/orders/{order_id}/verify")
def verify_order_pop(order_id: str, payload: Dict[str, Any] = Body(...)):
    clean_id = str(order_id).strip().replace(" ", "").replace("#", "")
    orders = db.fetch_orders()
    target_order = None
    for o in orders:
        if str(o.get("id")) == clean_id:
            target_order = o
            break

    if not target_order:
        raise HTTPException(status_code=404, detail="Order not found")

    verified_by = payload.get("verifiedBy", "Mpho (Owner)")
    now_time = datetime.now().strftime("%H:%M")

    pop = target_order.get("proofOfPayment") or {}
    pop["verified"] = True
    pop["verifiedAt"] = now_time
    pop["verifiedBy"] = verified_by
    pop["rejected"] = False

    target_order["paymentStatus"] = "Paid (EFT/PayShap Verified)"
    target_order["proofOfPayment"] = pop

    db.upsert_orders([target_order])
    return {"success": True, "order": target_order}

@app.post("/api/orders/{order_id}/reject")
def reject_order_pop(order_id: str, payload: Dict[str, Any] = Body(...)):
    clean_id = str(order_id).strip().replace(" ", "").replace("#", "")
    orders = db.fetch_orders()
    target_order = None
    for o in orders:
        if str(o.get("id")) == clean_id:
            target_order = o
            break

    if not target_order:
        raise HTTPException(status_code=404, detail="Order not found")

    reason = payload.get("reason", "Receipt reference not matching statement or incorrect amount.")
    rejected_by = payload.get("rejectedBy", "Mpho (Owner)")
    now_time = datetime.now().strftime("%H:%M")

    pop = target_order.get("proofOfPayment") or {}
    pop["rejected"] = True
    pop["rejectionReason"] = reason
    pop["rejectedAt"] = now_time
    pop["rejectedBy"] = rejected_by
    pop["verified"] = False

    target_order["paymentStatus"] = "POP Rejected (Re-upload Required)"
    target_order["proofOfPayment"] = pop

    db.upsert_orders([target_order])
    return {"success": True, "order": target_order}

@app.post("/api/shift_reconciliations")
def save_shift_reconciliation(payload: Dict[str, Any] = Body(...)):
    ok = db.create_reconciliation(payload)
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to save shift reconciliation to database")
    return {"success": True}

@app.get("/api/rollovers")
def get_monthly_rollovers():
    return {"rollovers": db.fetch_rollovers()}

@app.post("/api/rollovers")
def save_monthly_rollover(payload: Dict[str, Any] = Body(...)):
    ok = db.create_rollover(payload)
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to save monthly rollover")
    return {"success": True, "rollover": payload}

