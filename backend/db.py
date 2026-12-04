import os
import json
import requests
from typing import List, Dict, Any, Optional
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL", "https://cmujeaptbinntqqffkny.supabase.co")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "")

HEADERS = {
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
    "Prefer": "return=representation"
}

def get_supabase_headers(upsert: bool = False) -> Dict[str, str]:
    headers = dict(HEADERS)
    if upsert:
        headers["Prefer"] = "resolution=merge-duplicates,return=representation"
    return headers

def fetch_branches() -> List[Dict[str, Any]]:
    try:
        r = requests.get(f"{SUPABASE_URL}/rest/v1/branches?select=*", headers=HEADERS, timeout=8)
        if r.status_code == 200:
            branches = r.json()
            return [
                {
                    "name": b["name"],
                    "address": b["address"],
                    "machines_count": b.get("machines_count", 4),
                    "operator": b.get("operator_name", "Operator")
                }
                for b in branches
            ]
    except Exception as e:
        print(f"Error fetching branches from Supabase: {e}")
    return []

def fetch_machines_by_branch() -> Dict[str, List[Dict[str, Any]]]:
    try:
        r = requests.get(f"{SUPABASE_URL}/rest/v1/machines?select=*&order=code.asc", headers=HEADERS, timeout=8)
        if r.status_code == 200:
            machines = r.json()
            result: Dict[str, List[Dict[str, Any]]] = {}
            for m in machines:
                branch = m["branch_name"]
                if branch not in result:
                    result[branch] = []
                result[branch].append({
                    "id": m["id"],
                    "code": m["code"],
                    "type": m.get("type", "Washing Machine"),
                    "capacity": m.get("capacity", "10kg"),
                    "status": m.get("status", "Available"),
                    "currentOrderId": m.get("current_order_id"),
                    "timeRemainingMinutes": m.get("time_remaining_minutes")
                })
            return result
    except Exception as e:
        print(f"Error fetching machines from Supabase: {e}")
    return {}

def fetch_orders(branch: Optional[str] = None) -> List[Dict[str, Any]]:
    try:
        url = f"{SUPABASE_URL}/rest/v1/orders?select=*&order=created_at.desc"
        if branch:
            url += f"&branch=eq.{branch}"
        r = requests.get(url, headers=HEADERS, timeout=8)
        if r.status_code == 200:
            rows = r.json()
            return [
                {
                    "id": str(row.get("id")),
                    "timestamp": row.get("timestamp") or "",
                    "branch": row.get("branch"),
                    "staffName": row.get("staff_name") or "",
                    "machineCode": row.get("machine_code") or "",
                    "customerName": row.get("customer_name") or "",
                    "customerPhone": row.get("customer_phone") or "",
                    "unitNumber": row.get("unit_number"),
                    "serviceName": row.get("service_name") or "",
                    "ratePerUnit": float(row.get("rate_per_unit") or 0),
                    "weightOrQty": float(row.get("weight_or_qty") or 0),
                    "unit": row.get("unit") or "kg",
                    "itemsBreakdown": row.get("items_breakdown") or {},
                    "totalItemCount": int(row.get("total_item_count") or 0),
                    "itemsReturned": int(row.get("items_returned") or 0),
                    "paymentMethod": row.get("payment_method") or "",
                    "paymentStatus": row.get("payment_status") or "",
                    "amount": float(row.get("amount") or 0),
                    "status": row.get("status") or "Awaiting Start",
                    "customerSignedOff": bool(row.get("customer_signed_off")),
                    "signedOffAt": row.get("signed_off_at"),
                    "smsSent": bool(row.get("sms_sent")),
                    "startedAt": row.get("started_at"),
                    "durationMinutes": row.get("duration_minutes"),
                    "proofOfPayment": row.get("proof_of_payment"),
                    "createdAt": row.get("created_at") or ""
                }
                for row in rows
            ]
    except Exception as e:
        print(f"Error fetching orders from Supabase: {e}")
    return []

def upsert_orders(orders: List[Dict[str, Any]]) -> bool:
    if not orders:
        return True
    try:
        payload = []
        for o in orders:
            payload.append({
                "id": str(o.get("id")),
                "timestamp": o.get("timestamp") or "",
                "branch": o.get("branch"),
                "staff_name": o.get("staffName") or o.get("staff_name") or "",
                "machine_code": o.get("machineCode") or o.get("machine_code") or "",
                "customer_name": o.get("customerName") or o.get("customer_name") or "",
                "customer_phone": o.get("customerPhone") or o.get("customer_phone") or "",
                "unit_number": o.get("unitNumber") or o.get("unit_number"),
                "service_name": o.get("serviceName") or o.get("service_name") or "",
                "rate_per_unit": float(o.get("ratePerUnit") or o.get("rate_per_unit") or 0),
                "weight_or_qty": float(o.get("weightOrQty") or o.get("weight_or_qty") or 0),
                "unit": o.get("unit") or "kg",
                "items_breakdown": o.get("itemsBreakdown") or o.get("items_breakdown") or {},
                "total_item_count": int(o.get("totalItemCount") or o.get("total_item_count") or 0),
                "items_returned": int(o.get("itemsReturned") or o.get("items_returned") or 0),
                "payment_method": o.get("paymentMethod") or o.get("payment_method") or "",
                "payment_status": o.get("paymentStatus") or o.get("payment_status") or "",
                "amount": float(o.get("amount") or 0),
                "status": o.get("status") or "Awaiting Start",
                "customer_signed_off": bool(o.get("customerSignedOff") or o.get("customer_signed_off") or False),
                "signed_off_at": o.get("signedOffAt") or o.get("signed_off_at"),
                "sms_sent": bool(o.get("smsSent") or o.get("sms_sent") or False),
                "started_at": o.get("startedAt") or o.get("started_at"),
                "duration_minutes": o.get("durationMinutes") or o.get("duration_minutes"),
                "proof_of_payment": o.get("proofOfPayment") or o.get("proof_of_payment")
            })
        
        headers = get_supabase_headers(upsert=True)
        r = requests.post(f"{SUPABASE_URL}/rest/v1/orders", headers=headers, json=payload, timeout=8)
        return r.status_code in (200, 201)
    except Exception as e:
        print(f"Error upserting orders to Supabase: {e}")
        return False

def update_machines(machines_dict: Dict[str, List[Dict[str, Any]]]) -> bool:
    if not machines_dict:
        return True
    try:
        payload = []
        for branch_name, machine_list in machines_dict.items():
            for m in machine_list:
                payload.append({
                    "id": m.get("id"),
                    "branch_name": branch_name,
                    "code": m.get("code"),
                    "type": m.get("type", "Washing Machine"),
                    "capacity": m.get("capacity", "10kg"),
                    "status": m.get("status", "Available"),
                    "current_order_id": m.get("currentOrderId") or m.get("current_order_id"),
                    "time_remaining_minutes": m.get("timeRemainingMinutes") or m.get("time_remaining_minutes")
                })
        
        headers = get_supabase_headers(upsert=True)
        r = requests.post(f"{SUPABASE_URL}/rest/v1/machines", headers=headers, json=payload, timeout=8)
        return r.status_code in (200, 201)
    except Exception as e:
        print(f"Error updating machines to Supabase: {e}")
        return False

def create_reconciliation(rec: Dict[str, Any]) -> bool:
    try:
        headers = get_supabase_headers(upsert=False)
        payload = {
            "branch": rec.get("branch"),
            "operator_name": rec.get("operatorName") or rec.get("operator_name") or "Operator",
            "speedpoint_cash_total": float(rec.get("speedpointCashTotal") or rec.get("speedpoint_cash_total") or 0),
            "eft_payshap_total": float(rec.get("eftPayshapTotal") or rec.get("eft_payshap_total") or 0),
            "pending_total": float(rec.get("pendingTotal") or rec.get("pending_total") or 0),
            "orders_count": int(rec.get("ordersCount") or rec.get("orders_count") or 0),
            "notes": rec.get("notes") or ""
        }
        r = requests.post(f"{SUPABASE_URL}/rest/v1/shift_reconciliations", headers=headers, json=payload, timeout=8)
        return r.status_code in (200, 201)
    except Exception as e:
        print(f"Error creating reconciliation in Supabase: {e}")
        return False

ROLLOVERS_FILE = os.path.join(os.path.dirname(__file__), "monthly_rollovers.json")

def fetch_rollovers() -> List[Dict[str, Any]]:
    results = []
    if os.path.exists(ROLLOVERS_FILE):
        try:
            with open(ROLLOVERS_FILE, "r", encoding="utf-8") as f:
                results = json.load(f)
        except Exception as e:
            print(f"Error reading rollovers file: {e}")

    # If local file is empty, check Supabase backup in shift_reconciliations
    if not results:
        try:
            url = f"{SUPABASE_URL}/rest/v1/shift_reconciliations?notes=like.MONTHLY_ROLLOVER*&order=created_at.desc"
            r = requests.get(url, headers=HEADERS, timeout=8)
            if r.status_code == 200:
                rows = r.json()
                for row in rows:
                    notes_str = row.get("notes") or ""
                    if notes_str.startswith("MONTHLY_ROLLOVER:"):
                        parts = notes_str.split(":", 2)
                        if len(parts) >= 3:
                            try:
                                parsed = json.loads(parts[2])
                                results.append(parsed)
                            except Exception:
                                pass
                if results:
                    try:
                        with open(ROLLOVERS_FILE, "w", encoding="utf-8") as f:
                            json.dump(results, f, indent=2)
                    except Exception:
                        pass
        except Exception as e:
            print(f"Error fetching rollovers backup from Supabase: {e}")

    return results

def create_rollover(rec: Dict[str, Any]) -> bool:
    try:
        current = fetch_rollovers()
        rec_id = str(rec.get("id") or rec.get("monthKey"))
        rec["id"] = rec_id
        # Remove any previous version of this month and insert latest
        current = [r for r in current if str(r.get("id")) != rec_id and str(r.get("monthKey")) != str(rec.get("monthKey"))]
        current.insert(0, rec)

        try:
            with open(ROLLOVERS_FILE, "w", encoding="utf-8") as f:
                json.dump(current, f, indent=2)
        except Exception:
            pass

        # Also backup to Supabase shift_reconciliations table
        create_reconciliation({
            "branch": "All Branches",
            "operatorName": rec.get("closedBy", "Mpho (Owner)"),
            "speedpointCashTotal": float(rec.get("counterTotal") or 0),
            "eftPayshapTotal": float(rec.get("eftTotal") or 0),
            "pendingTotal": 0,
            "ordersCount": int(rec.get("ordersCount") or 0),
            "notes": f"MONTHLY_ROLLOVER:{rec.get('monthKey')}:{json.dumps(rec)}"
        })
        return True
    except Exception as e:
        print(f"Error creating monthly rollover: {e}")
        return False

# In-memory high-speed session registry
IN_MEMORY_SESSIONS: Dict[str, Dict[str, Any]] = {}

def get_active_session(email: str) -> Optional[Dict[str, Any]]:
    """Instant O(1) in-memory lookup for concurrent session locking."""
    clean_email = email.lower().strip()
    return IN_MEMORY_SESSIONS.get(clean_email)

def save_active_session(email: str, session_token: str, device_name: str) -> bool:
    """Instant in-memory session registration."""
    from datetime import datetime, timezone
    clean_email = email.lower().strip()
    now_iso = datetime.now(timezone.utc).isoformat()
    session_data = {
        "email": clean_email,
        "session_token": session_token,
        "device_name": device_name or "Station Device",
        "is_active": True,
        "last_heartbeat": now_iso
    }
    IN_MEMORY_SESSIONS[clean_email] = session_data
    return True

def update_session_heartbeat(email: str, session_token: str) -> bool:
    """Instant heartbeat update."""
    from datetime import datetime, timezone
    clean_email = email.lower().strip()
    now_iso = datetime.now(timezone.utc).isoformat()
    if clean_email in IN_MEMORY_SESSIONS:
        if IN_MEMORY_SESSIONS[clean_email]["session_token"] == session_token:
            IN_MEMORY_SESSIONS[clean_email]["last_heartbeat"] = now_iso
            IN_MEMORY_SESSIONS[clean_email]["is_active"] = True
            return True
    return False

def clear_session(email: str) -> bool:
    """Instant session release on logout."""
    clean_email = email.lower().strip()
    if clean_email in IN_MEMORY_SESSIONS:
        IN_MEMORY_SESSIONS[clean_email]["is_active"] = False
    return True

def get_all_active_sessions() -> List[Dict[str, Any]]:
    return list(IN_MEMORY_SESSIONS.values())

ACCOUNTS_FILE = os.path.join(os.path.dirname(__file__), "staff_accounts.json")

DEFAULT_ACCOUNTS: List[Dict[str, Any]] = [
    {"id": "usr-absa", "name": "Nokulunga", "role": "Operator", "assignedBranch": "Absa Towers", "email": "towers@laundrylab.com", "password": "Towers@2026"},
    {"id": "usr-encore", "name": "Smiso", "role": "Operator", "assignedBranch": "The Encore", "email": "encore@laundrylab.com", "password": "Encore@2026"},
    {"id": "usr-zuri", "name": "Ntombi", "role": "Operator", "assignedBranch": "Zuri", "email": "zuri@laundrylab.com", "password": "Zuri@2026"},
    {"id": "usr-nala", "name": "Nokulunga", "role": "Operator", "assignedBranch": "Nala", "email": "nala@laundrylab.com", "password": "Nala@2026"},
    {"id": "usr-anthem", "name": "Unassigned", "role": "Operator", "assignedBranch": "The Anthem", "email": "anthem@laundrylab.com", "password": "Anthem@2026"},
    {"id": "usr-benchmark", "name": "Olga", "role": "Operator", "assignedBranch": "The Benchmark", "email": "benchmark@laundrylab.com", "password": "Benchmark@2026"},
    {"id": "usr-admin", "name": "Mpho (Owner)", "role": "Owner", "assignedBranch": "All Branches", "email": "mpho@laundylab.com", "password": "Mpho@2026"},
]

def sanitize_account(acc: Dict[str, Any]) -> Dict[str, Any]:
    """Returns public-safe account fields without exposing passwords."""
    return {
        "id": acc.get("id", ""),
        "name": acc.get("name", ""),
        "role": acc.get("role", "Operator"),
        "assignedBranch": acc.get("assignedBranch", "Unassigned"),
        "email": acc.get("email", ""),
    }

def fetch_accounts() -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []
    if os.path.exists(ACCOUNTS_FILE):
        try:
            with open(ACCOUNTS_FILE, "r", encoding="utf-8") as f:
                loaded = json.load(f)
                if isinstance(loaded, list) and loaded:
                    results = loaded
        except Exception as e:
            print(f"Error reading accounts file: {e}")

    if not results:
        try:
            url = f"{SUPABASE_URL}/rest/v1/shift_reconciliations?notes=like.STAFF_ACCOUNTS*&order=created_at.desc&limit=1"
            r = requests.get(url, headers=HEADERS, timeout=8)
            if r.status_code == 200:
                rows = r.json()
                for row in rows:
                    notes_str = row.get("notes") or ""
                    if notes_str.startswith("STAFF_ACCOUNTS:"):
                        raw_json = notes_str.split(":", 1)[1]
                        parsed = json.loads(raw_json)
                        if isinstance(parsed, list) and parsed:
                            results = parsed
                            break
        except Exception as e:
            print(f"Error fetching accounts snapshot from Supabase: {e}")

    if not results:
        results = [dict(a) for a in DEFAULT_ACCOUNTS]

    if not os.path.exists(ACCOUNTS_FILE):
        try:
            with open(ACCOUNTS_FILE, "w", encoding="utf-8") as f:
                json.dump(results, f, indent=2)
        except Exception:
            pass

    return results

def save_accounts(accounts: List[Dict[str, Any]], updated_by: str = "Mpho (Owner)") -> bool:
    try:
        with open(ACCOUNTS_FILE, "w", encoding="utf-8") as f:
            json.dump(accounts, f, indent=2)
    except Exception as e:
        print(f"Error saving local accounts file: {e}")

    try:
        create_reconciliation({
            "branch": "All Branches",
            "operatorName": updated_by,
            "speedpointCashTotal": 0,
            "eftPayshapTotal": 0,
            "pendingTotal": 0,
            "ordersCount": len(accounts),
            "notes": f"STAFF_ACCOUNTS:{json.dumps(accounts)}",
        })
    except Exception as e:
        print(f"Error backing up accounts to Supabase: {e}")
    return True

def find_account_by_login(identifier: str) -> Optional[Dict[str, Any]]:
    clean = identifier.lower().strip()
    if not clean:
        return None
    for acc in fetch_accounts():
        if str(acc.get("email", "")).lower().strip() == clean:
            return acc
    return None

def find_account_by_id(account_id: str) -> Optional[Dict[str, Any]]:
    for acc in fetch_accounts():
        if str(acc.get("id", "")) == str(account_id):
            return acc
    return None

