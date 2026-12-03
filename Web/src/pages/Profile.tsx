import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { getInitials } from '../utils/user';
import { isDepartmentHeadUser } from '../utils/roles';

const DEFAULT_VIEW_KEY = 'selu_dept_head_default_view';

export default function Profile() {
  const { user } = useAuth();
  const hasTaskCenter = isDepartmentHeadUser(user);

  const [defaultToTasks, setDefaultToTasks] = useState<boolean>(() => {
    try {
      const val = localStorage.getItem(DEFAULT_VIEW_KEY);
      return val === 'tasks';
    } catch {
      return false;
    }
  });

  const handleToggleDefaultView = (toTasks: boolean) => {
    setDefaultToTasks(toTasks);
    try {
      localStorage.setItem(DEFAULT_VIEW_KEY, toTasks ? 'tasks' : 'overview');
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="profile">
      <div className="page-head">
        <h1>My profile</h1>
      </div>
      <div className="card profile-card">
        <div className="profile-head">
          <div className="avatar-lg" aria-hidden="true">
            {getInitials(user?.fullName, user?.email)}
          </div>
          <div className="profile-info">
            <h2 className="profile-name">{user?.fullName || 'User'}</h2>
            <p className="profile-email">{user?.email}</p>
          </div>
        </div>

        <div className="field-list">
          <div className="field">
            <span className="field-label">W-Number</span>
            <div className="field-value">
              {user?.wNumber || <span className="field-value-muted">Not provided</span>}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Roles</span>
            <div className="role-list">
              {user?.roles && user.roles.length > 0 ? (
                user.roles.map((r: string) => (
                  <span key={r} className="role">
                    {r}
                  </span>
                ))
              ) : (
                <span className="role">Student</span>
              )}
            </div>
          </div>
        </div>

        {hasTaskCenter && (
          <div className="profile-section-block">
            <h3 className="profile-section-title">Default Dashboard View</h3>
            <p className="profile-section-desc">
              Choose which workspace opens first when you log into Roomie&rsquo;s Forms.
            </p>
            <label className="dept-notif-option">
              <input
                type="checkbox"
                checked={defaultToTasks}
                onChange={(e) => handleToggleDefaultView(e.target.checked)}
              />
              <div className="dept-notif-content">
                <div className="dept-notif-heading">
                  <strong>Default to Task Center &amp; Approvals</strong>
                </div>
                <p>Skip the Program Outcomes summary and land straight into your active review queue.</p>
              </div>
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
