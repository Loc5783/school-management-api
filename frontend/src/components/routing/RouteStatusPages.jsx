import { Link, useLocation } from 'react-router-dom';
import Icon from '../Icon';
import { getStoredSuperAdminUser, getStoredTenant, getStoredUser } from '../../utils/storage';
import { getHomePathForUser, getUserRoleBadgeLabel } from '../../utils/roleWorkspaceConfig';

const cardWrapStyle = {
  maxWidth: 600,
  margin: '32px auto',
  padding: '32px 28px',
  textAlign: 'center',
  borderRadius: 18,
  border: '1px solid #DFD3B6',
  background: 'linear-gradient(180deg, #FFFDF7 0%, #FAF2DD 100%)',
  boxShadow: '0 10px 28px rgba(15, 23, 42, 0.06)'
};

/**
 * Màn hình thông báo 403 — Không đủ thẩm quyền truy cập trang hoặc hồ sơ ngoài phạm vi — [P1-2].
 */
export function ForbiddenPage({
  title = 'Bạn không có quyền xem trang này',
  customMessage = '',
  backTo = '',
  backLabel = 'Về trang chủ'
}) {
  const user = getStoredUser() || getStoredSuperAdminUser();
  const tenant = getStoredTenant();
  const homePath = backTo || (user?.role === 'superadmin' ? '/multi-school' : getHomePathForUser(user, tenant));
  const roleLabel = user ? getUserRoleBadgeLabel(user) : '';

  return (
    <section className="content-card" role="alert" aria-label="Thông báo hạn chế quyền truy cập (403)" style={cardWrapStyle}>
      <div
        style={{
          width: 56,
          height: 56,
          margin: '0 auto 14px',
          borderRadius: 16,
          background: '#FEF2F2',
          color: '#B91C1C',
          border: '1px solid #FECACA',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        <Icon name="shield" size={26} />
      </div>
      <p className="card-kicker" style={{ color: '#B91C1C', marginBottom: 6 }}>
        MÃ TRẠNG THÁI 403 · GIỚI HẠN PHÂN QUYỀN
      </p>
      <h2 style={{ margin: '0 0 10px', fontSize: 22, color: '#0F172A' }}>{title}</h2>
      <p style={{ margin: '0 auto 20px', maxWidth: 480, fontSize: 14.5, lineHeight: 1.6, color: '#475569' }}>
        {customMessage ||
          `Tài khoản hiện tại${roleLabel ? ` (${roleLabel})` : ''} không được phân quyền truy cập chức năng này. Vui lòng quay về trang làm việc chính hoặc liên hệ Quản trị nhà trường nếu cần cấp thêm quyền.`}
      </p>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Link className="button button-primary" to={homePath}>
          <Icon name="arrowLeft" size={16} /> {backLabel}
        </Link>
      </div>
    </section>
  );
}

/**
 * Màn hình thông báo 404 — Đường dẫn không tồn tại — [P1-2].
 */
export function NotFoundPage({ customMessage = '' }) {
  const location = useLocation();
  const hasToken = Boolean(localStorage.getItem('token') || localStorage.getItem('superadmin_token'));
  const user = getStoredUser() || getStoredSuperAdminUser();
  const tenant = getStoredTenant();
  const homePath = !hasToken
    ? '/login'
    : user?.role === 'superadmin'
      ? '/multi-school'
      : getHomePathForUser(user, tenant);
  const btnLabel = hasToken ? 'Về trang chủ' : 'Về trang đăng nhập';

  return (
    <section className="content-card" role="alert" aria-label="Thông báo không tìm thấy trang (404)" style={cardWrapStyle}>
      <div
        style={{
          width: 56,
          height: 56,
          margin: '0 auto 14px',
          borderRadius: 16,
          background: '#FFFBEB',
          color: '#B45309',
          border: '1px solid #FDE68A',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        <Icon name="alertTriangle" size={26} />
      </div>
      <p className="card-kicker" style={{ color: '#B45309', marginBottom: 6 }}>
        MÃ TRẠNG THÁI 404 · ĐƯỜNG DẪN KHÔNG TỒN TẠI
      </p>
      <h2 style={{ margin: '0 0 10px', fontSize: 22, color: '#0F172A' }}>
        Không tìm thấy trang bạn yêu cầu
      </h2>
      <p style={{ margin: '0 auto 20px', maxWidth: 480, fontSize: 14.5, lineHeight: 1.6, color: '#475569' }}>
        {customMessage || (
          <>
            Đường dẫn <code>{location.pathname}</code> không tồn tại hoặc đã được thay đổi trên hệ thống.
          </>
        )}
      </p>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Link className="button button-primary" to={homePath}>
          <Icon name="arrowLeft" size={16} /> {btnLabel}
        </Link>
      </div>
    </section>
  );
}
