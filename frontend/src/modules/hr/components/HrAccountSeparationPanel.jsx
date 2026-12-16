/**
 * @fileoverview Khối đối soát Tài khoản Nhân sự & phân tách rõ Tài khoản Admin Vận hành Trường (`HrAccountSeparationPanel.jsx`).
 *
 * Nghiệp vụ:
 * - Chỉ đồng bộ và đưa vào Chấm công / Bảng lương các tài khoản nhân sự chuyên môn (BGH, Giáo viên, Kế toán, Bếp, HR, Bảo vệ).
 * - Hiển thị tách biệt danh sách Tài khoản Admin trường (`role === 'admin'`) với nhãn "Quản trị vận hành · Không chấm công"
 *   để bộ phận Nhân sự (HR) nhận diện rõ ràng, không bao giờ đưa nhầm vào danh sách chấm công hay bảng lương.
 */
import Icon from '../../../components/Icon';
import '../styles/hrAccountSeparation.css';

/**
 * Khối hiển thị dưới bảng Hồ sơ Nhân sự (`/hr?tab=employees`).
 * @param {object} props
 * @returns {JSX.Element}
 */
export default function HrAccountSeparationPanel({
  unlinkedAccounts = [],
  operationalAdmins = [],
  roleText = {},
  syncingStaff = false,
  onSyncStaff,
  onSetupIndividual
}) {
  return (
    <div className="kx-hr-sep-grid">
      {/* Khối 1: Tài khoản Nhân sự hưởng lương & chấm công */}
      <section className="kx-hr-sep-card" aria-label="Đồng bộ tài khoản nhân sự và bảng lương">
        <div className="kx-hr-sep-head">
          <div>
            <p className="kx-hr-sep-kicker">TÀI KHOẢN NHÂN SỰ &amp; BẢNG LƯƠNG</p>
            <h3 className="kx-hr-sep-title">
              {unlinkedAccounts.length > 0
                ? `${unlinkedAccounts.length} tài khoản nhân sự chưa gắn hồ sơ lương`
                : 'Tất cả tài khoản nhân sự hưởng lương đã có hồ sơ'}
            </h3>
            <p className="kx-hr-sep-desc">
              Áp dụng chấm công &amp; tính lương cho Ban giám hiệu, Giáo viên, Kế toán, Bếp, Nhân sự và Bảo vệ.
              Tài khoản Admin vận hành trường và Phụ huynh luôn được tách riêng.
            </p>
          </div>
          {unlinkedAccounts.length > 0 ? (
            <button
              type="button"
              className="button button-primary"
              disabled={syncingStaff}
              onClick={onSyncStaff}
            >
              <Icon name="users" size={15} />
              {syncingStaff ? 'Đang đồng bộ...' : `Đồng bộ ${unlinkedAccounts.length} tài khoản`}
            </button>
          ) : (
            <span className="kx-hr-sep-badge">
              <Icon name="checkCircle" size={13} /> Đã khớp 100%
            </span>
          )}
        </div>

        {unlinkedAccounts.length > 0 && (
          <div className="staff-account-list">
            {unlinkedAccounts.map((account) => {
              const displayName = account.profile?.fullName || account.username;
              return (
                <article key={account._id}>
                  <span className="staff-account-avatar">
                    {String(displayName).slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <strong>{displayName}</strong>
                    <small>
                      @{account.username} · {roleText[account.role] || account.role}
                      {account.employeeInfo?.baseSalary > 0 ? ' · Đã có mức lương' : ' · Chưa đặt lương'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary button-sm"
                    onClick={() => onSetupIndividual(account)}
                  >
                    Thiết lập riêng
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Khối 2: Phân biệt rõ Tài khoản Admin trường (Quản trị vận hành - Không chấm công) */}
      <section className="kx-hr-sep-card is-admin-ops" aria-label="Tài khoản Admin quản trị vận hành trường">
        <div className="kx-hr-sep-head">
          <div>
            <p className="kx-hr-sep-kicker">TÀI KHOẢN ADMIN TRƯỜNG (QUẢN TRỊ VẬN HÀNH)</p>
            <h3 className="kx-hr-sep-title">
              {operationalAdmins.length > 0
                ? `${operationalAdmins.length} tài khoản Admin vận hành (Không chấm công)`
                : 'Tách biệt hoàn toàn khỏi Chấm công & Bảng lương'}
            </h3>
            <p className="kx-hr-sep-desc">
              Tài khoản Admin trường chỉ dùng quản lý cấu hình &amp; vận hành trường học. Người giữ tài khoản này nếu
              làm việc chuyên môn tại trường sẽ chấm công bằng một tài khoản nhân sự cá nhân riêng.
            </p>
          </div>
          <span className="kx-hr-sep-badge amber">
            <Icon name="shield" size={13} /> Không chấm công
          </span>
        </div>

        {operationalAdmins.length > 0 && (
          <div className="kx-hr-admin-list">
            {operationalAdmins.map((adm) => {
              const admName = adm.fullName || adm.username;
              return (
                <div key={adm._id} className="kx-hr-admin-item">
                  <div className="kx-hr-admin-meta">
                    <span className="kx-hr-admin-avatar">
                      {String(admName).trim().slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <strong>{admName}</strong>
                      <small>
                        @{adm.username} · {adm.isBranchAdmin ? `Admin Phân hiệu (${adm.campus})` : 'Admin Quản trị Trường'}
                      </small>
                    </div>
                  </div>
                  <span className="kx-hr-sep-badge amber">Chỉ quản trị vận hành</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
