import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLaundry } from '../context/LaundryContext';
import { Sparkles, LogIn, KeyRound } from 'lucide-react';
import { BranchName } from '../types/laundry';

export const Login: React.FC = () => {
  const { login } = useAuth();
  const { setCurrentBranch, setCurrentRole } = useLaundry();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLocked(false);
    setIsSubmitting(true);

    const result = await login(email, password);
    setIsSubmitting(false);

    if (result.success && result.user) {
      if (result.user.role === 'Owner') {
        setCurrentRole('Owner');
        navigate('/admin');
      } else {
        setCurrentRole('Operator');
        if (result.user.assignedBranch !== 'Unassigned' && result.user.assignedBranch !== 'All Branches') {
          setCurrentBranch(result.user.assignedBranch as BranchName);
        }
        navigate('/staff');
      }
    } else if (result.success) {
      navigate('/');
    } else {
      if (result.isLocked) {
        setIsLocked(true);
        setError(result.error || 'This station account is currently active on another device.');
      } else {
        setIsLocked(false);
        setError(result.error || 'Invalid username/email or password. Please try again.');
      }
    }
  };

  return (
    <div className="app-container" style={{ maxWidth: '640px', paddingTop: '60px' }}>
      <div className="glass-card" style={{ padding: '36px' }}>
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <div className="logo-icon" style={{ margin: '0 auto 12px auto', width: '56px', height: '56px', fontSize: '26px' }}>
            <Sparkles />
          </div>
          <h2 style={{ fontSize: '26px', background: 'linear-gradient(90deg, #ffffff, #93c5fd)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            LaundryLab Access Portal
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '14px', marginTop: '4px' }}>
            Sign in to your allocated branch staff station or owner administration portal
          </p>
        </div>

        <form onSubmit={handleLoginSubmit} style={{ marginBottom: '16px' }}>
          {error && (
            <div style={{ 
              background: isLocked ? 'rgba(239, 68, 68, 0.1)' : 'var(--danger-light)', 
              color: '#b91c1c', 
              border: isLocked ? '1px solid #f87171' : 'none',
              padding: '14px', 
              borderRadius: '10px', 
              marginBottom: '16px', 
              fontSize: '13.5px',
              lineHeight: 1.5
            }}>
              {isLocked && <strong style={{ display: 'block', marginBottom: '4px' }}>🔒 Station In Use (Device Lock)</strong>}
              {error}
            </div>
          )}

          <div className="form-group" style={{ marginBottom: '16px' }}>
            <label htmlFor="login-identifier">Username or Email Address</label>
            <input 
              id="login-identifier"
              name="identifier"
              type="text" 
              autoComplete="username"
              className="custom-input" 
              placeholder="e.g. mpho@laundylab.com or username"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group" style={{ marginBottom: '24px' }}>
            <label htmlFor="login-password" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <KeyRound size={14} style={{ color: 'var(--text-muted)' }} /> Password
            </label>
            <input 
              id="login-password"
              name="password"
              type="password" 
              autoComplete="current-password"
              className="custom-input" 
              placeholder="••••••••"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </div>

          <button 
            type="submit" 
            className="btn btn-primary" 
            style={{ width: '100%', padding: '12px' }}
            disabled={isSubmitting}
          >
            <LogIn size={16} /> {isSubmitting ? 'Verifying Station Access...' : 'Sign In to Assigned Branch'}
          </button>
        </form>

        <p style={{ marginTop: '20px', marginBottom: 0, textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
          Staff credentials and laundromat branch assignments are managed in the Owner Portal.
        </p>
      </div>
    </div>
  );
};
