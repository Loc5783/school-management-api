/**
 * @fileoverview Khối bổ nhiệm nhanh Admin Phân hiệu & Phó phụ trách trong `CampusConfigModal` (kèm kiểm tra trùng tài khoản toàn hệ thống).
 */
import { useEffect, useState } from 'react';
import { checkAccountAvailability } from '../api/campusAccountApi';

const generateQuickStaffPassword = () => {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  let out = 'Kd#';
  out += upper.charAt(Math.floor(Math.random() * upper.length));
  out += lower.charAt(Math.floor(Math.random() * lower.length));
  out += digits.charAt(Math.floor(Math.random() * digits.length));
  for (let i = 0; i < 6; i += 1) {
    out += all.charAt(Math.floor(Math.random() * all.length));
  }
  return out;
};

const isSchoolWidePrincipalCandidate = (u) => {
  if (!u || u.role !== 'principal') return false;
  const pos = u.position || u.employeeInfo?.position || '';
  return !pos || pos === 'principal';
};

/**
 * Khối gán hoặc tạo nhanh tài khoản Admin Phân hiệu & Phó phụ trách cho phân hiệu con.
 *
 * @param {object} props
 * @param {object} props.campusModal - State modal phân hiệu
 * @param {Function} props.setCampusModal - Setter state modal
 * @param {Array} props.staffCandidates - Danh sách nhân sự để chọn
 * @param {Function} props.isBranchLockedUser - Kiểm tra tài khoản đã khóa phân hiệu chưa
 * @param {Function} props.suggestUsernameFromFullName - Tự gợi ý username từ họ tên
 */
export default function CampusLeaderAssignSection({
  campusModal,
  setCampusModal,
  staffCandidates = [],
  isBranchLockedUser,
  suggestUsernameFromFullName
}) {
  const [adminUserCheck, setAdminUserCheck] = useState(null);
  const [vpUserCheck, setVpUserCheck] = useState(null);

  const adminNewUser = campusModal.adminMode === 'create_new' ? String(campusModal.newCampusAdmin?.username || '').trim() : '';
  const vpNewUser = campusModal.vpMode === 'create_new' ? String(campusModal.newVicePrincipal?.username || '').trim() : '';

  useEffect(() => {
    if (!adminNewUser || adminNewUser.length < 3) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkAccountAvailability({ username: adminNewUser })
        .then((res) => {
          if (!cancelled) setAdminUserCheck(res.data?.data?.username || null);
        })
        .catch(() => {});
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [adminNewUser]);

  useEffect(() => {
    if (!vpNewUser || vpNewUser.length < 3) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkAccountAvailability({ username: vpNewUser })
        .then((res) => {
          if (!cancelled) setVpUserCheck(res.data?.data?.username || null);
        })
        .catch(() => {});
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [vpNewUser]);

  const switchLeaderMode = (roleField, nextMode, objField) => {
    setCampusModal((prev) => {
      const currentObj = prev[objField] || {};
      return {
        ...prev,
        [roleField]: nextMode,
        [objField]:
          nextMode === 'create_new' && !currentObj.password
            ? { ...currentObj, password: generateQuickStaffPassword() }
            : currentObj
      };
    });
  };

  return (
    <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
      {/* 1. Admin Phân hiệu */}
      <div style={{ padding: '11px 13px', borderRadius: 12, background: '#F6FBF2', border: '1px solid #CFE8B4' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <strong style={{ fontSize: 13.2, color: '#14532D' }}>1. Admin Phân hiệu (Quản trị cơ sở này)</strong>
          <div style={{ display: 'inline-flex', gap: 6 }}>
            <button
              type="button"
              className={campusModal.adminMode === 'existing' ? 'button button-primary' : 'button button-secondary'}
              style={{ padding: '3px 10px', fontSize: 12 }}
              onClick={() => switchLeaderMode('adminMode', 'existing', 'newCampusAdmin')}
            >
              Chọn TK có sẵn
            </button>
            <button
              type="button"
              className={campusModal.adminMode === 'create_new' ? 'button button-primary' : 'button button-secondary'}
              style={{ padding: '3px 10px', fontSize: 12 }}
              onClick={() => switchLeaderMode('adminMode', 'create_new', 'newCampusAdmin')}
            >
              + Tạo TK nhanh
            </button>
          </div>
        </div>

        {campusModal.adminMode === 'existing' ? (
          <select
            value={campusModal.campusAdminUserId || ''}
            onChange={(e) => setCampusModal({ ...campusModal, campusAdminUserId: e.target.value })}
            style={{ width: '100%' }}
          >
            <option value="">-- Chưa gán Admin Phân hiệu --</option>
            {staffCandidates
              .filter((u) => !(u.role === 'admin' && !isBranchLockedUser(u)))
              .map((u) => (
                <option key={u._id} value={u._id}>
                  {u.profile?.fullName || u.username} (@{u.username}) — {u.campus || 'Cơ sở chính'}
                </option>
              ))}
          </select>
        ) : (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
              <input
                placeholder="Họ tên Admin PH *"
                value={campusModal.newCampusAdmin.fullName}
                onChange={(e) => {
                  const fullName = e.target.value;
                  setCampusModal((m) => ({
                    ...m,
                    newCampusAdmin: {
                      ...m.newCampusAdmin,
                      fullName,
                      username: suggestUsernameFromFullName(fullName, 'campus_admin')
                    }
                  }));
                }}
              />
              <input
                placeholder="@username (duy nhất hệ thống) *"
                value={campusModal.newCampusAdmin.username}
                onChange={(e) =>
                  setCampusModal((m) => ({
                    ...m,
                    newCampusAdmin: { ...m.newCampusAdmin, username: e.target.value }
                  }))
                }
              />
              <input
                type="text"
                placeholder="Mật khẩu tự sinh *"
                value={campusModal.newCampusAdmin.password}
                onChange={(e) =>
                  setCampusModal((m) => ({
                    ...m,
                    newCampusAdmin: { ...m.newCampusAdmin, password: e.target.value }
                  }))
                }
              />
            </div>
            {adminNewUser.length >= 3 && adminUserCheck?.checked && (
              <small style={{ display: 'block', marginTop: 5, fontWeight: 700, color: adminUserCheck.available ? '#15803D' : '#DC2626' }}>
                {adminUserCheck.available ? '✓ ' : '✗ '}{adminUserCheck.message}
                {!adminUserCheck.available && adminUserCheck.suggestedUsername && (
                  <button
                    type="button"
                    style={{ marginLeft: 6, border: 'none', background: 'none', color: '#166534', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                    onClick={() =>
                      setCampusModal((m) => ({
                        ...m,
                        newCampusAdmin: { ...m.newCampusAdmin, username: adminUserCheck.suggestedUsername }
                      }))
                    }
                  >
                    Dùng @{adminUserCheck.suggestedUsername}
                  </button>
                )}
              </small>
            )}
          </div>
        )}
      </div>

      {/* 2. Phó Hiệu trưởng phụ trách Cơ sở */}
      <div style={{ padding: '11px 13px', borderRadius: 12, background: '#FFFDF6', border: '1px solid #DFD3B6' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <strong style={{ fontSize: 13.2, color: '#14532D' }}>2. Phó Hiệu trưởng phụ trách (Chuyên môn &amp; Bán trú)</strong>
          <div style={{ display: 'inline-flex', gap: 6 }}>
            <button
              type="button"
              className={campusModal.vpMode === 'existing' ? 'button button-primary' : 'button button-secondary'}
              style={{ padding: '3px 10px', fontSize: 12 }}
              onClick={() => switchLeaderMode('vpMode', 'existing', 'newVicePrincipal')}
            >
              Chọn TK có sẵn
            </button>
            <button
              type="button"
              className={campusModal.vpMode === 'create_new' ? 'button button-primary' : 'button button-secondary'}
              style={{ padding: '3px 10px', fontSize: 12 }}
              onClick={() => switchLeaderMode('vpMode', 'create_new', 'newVicePrincipal')}
            >
              + Tạo TK nhanh
            </button>
          </div>
        </div>

        {campusModal.vpMode === 'existing' ? (
          <>
            <select
              value={campusModal.vicePrincipalUserId || ''}
              onChange={(e) => setCampusModal({ ...campusModal, vicePrincipalUserId: e.target.value })}
              style={{ width: '100%' }}
            >
              <option value="">-- Chưa gán Phó Hiệu trưởng riêng cho cơ sở --</option>
              {staffCandidates
                .filter((u) => u.role !== 'admin' && !isSchoolWidePrincipalCandidate(u))
                .map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.profile?.fullName || u.username} (@{u.username}) — {u.campus || 'Cơ sở chính'}
                  </option>
                ))}
            </select>
            <small style={{ display: 'block', marginTop: 4, fontSize: 11.5, color: '#64748b' }}>
              Lưu ý: Tài khoản Hiệu trưởng toàn trường mặc định quản lý mọi cơ sở nên được ẩn khỏi ô Phó Hiệu trưởng cơ sở để tránh bị hạ nhầm chức danh.
            </small>
          </>
        ) : (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
              <input
                placeholder="Họ tên Phó phụ trách *"
                value={campusModal.newVicePrincipal.fullName}
                onChange={(e) => {
                  const fullName = e.target.value;
                  setCampusModal((m) => ({
                    ...m,
                    newVicePrincipal: {
                      ...m.newVicePrincipal,
                      fullName,
                      username: suggestUsernameFromFullName(fullName, 'vice_principal')
                    }
                  }));
                }}
              />
              <input
                placeholder="@username (duy nhất hệ thống) *"
                value={campusModal.newVicePrincipal.username}
                onChange={(e) =>
                  setCampusModal((m) => ({
                    ...m,
                    newVicePrincipal: { ...m.newVicePrincipal, username: e.target.value }
                  }))
                }
              />
              <input
                type="text"
                placeholder="Mật khẩu tự sinh *"
                value={campusModal.newVicePrincipal.password}
                onChange={(e) =>
                  setCampusModal((m) => ({
                    ...m,
                    newVicePrincipal: { ...m.newVicePrincipal, password: e.target.value }
                  }))
                }
              />
            </div>
            {vpNewUser.length >= 3 && vpUserCheck?.checked && (
              <small style={{ display: 'block', marginTop: 5, fontWeight: 700, color: vpUserCheck.available ? '#15803D' : '#DC2626' }}>
                {vpUserCheck.available ? '✓ ' : '✗ '}{vpUserCheck.message}
                {!vpUserCheck.available && vpUserCheck.suggestedUsername && (
                  <button
                    type="button"
                    style={{ marginLeft: 6, border: 'none', background: 'none', color: '#166534', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                    onClick={() =>
                      setCampusModal((m) => ({
                        ...m,
                        newVicePrincipal: { ...m.newVicePrincipal, username: vpUserCheck.suggestedUsername }
                      }))
                    }
                  >
                    Dùng @{vpUserCheck.suggestedUsername}
                  </button>
                )}
              </small>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
