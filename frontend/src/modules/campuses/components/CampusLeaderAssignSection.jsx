/**
 * @fileoverview Khối bổ nhiệm nhanh Admin Phân hiệu & Phó phụ trách trong `CampusConfigModal`.
 */

const generateQuickStaffPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = 'Kd@';
  for (let i = 0; i < 7; i += 1) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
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
              placeholder="@username (tự gợi ý) *"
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
        )}
      </div>

      {/* 2. Phó phụ trách Phân hiệu */}
      <div style={{ padding: '11px 13px', borderRadius: 12, background: '#FFFDF6', border: '1px solid #DFD3B6' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <strong style={{ fontSize: 13.2, color: '#14532D' }}>2. Phó phụ trách (Chuyên môn &amp; Bán trú)</strong>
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
          <select
            value={campusModal.vicePrincipalUserId || ''}
            onChange={(e) => setCampusModal({ ...campusModal, vicePrincipalUserId: e.target.value })}
            style={{ width: '100%' }}
          >
            <option value="">-- Chưa gán Phó phụ trách --</option>
            {staffCandidates
              .filter((u) => u.role !== 'admin')
              .map((u) => (
                <option key={u._id} value={u._id}>
                  {u.profile?.fullName || u.username} (@{u.username}) — {u.campus || 'Cơ sở chính'}
                </option>
              ))}
          </select>
        ) : (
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
              placeholder="@username (tự gợi ý) *"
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
        )}
      </div>
    </div>
  );
}
