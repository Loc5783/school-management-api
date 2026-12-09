/**
 * Thanh điều hướng "Quay lại" & đường dẫn vị trí (Breadcrumb) dùng chung cho các trang con.
 * - Luôn hiển thị nổi bật ngay đầu trang để người dùng quay về trang trước chỉ với 1 cú nhấp.
 * - Xử lý điều hướng an toàn (ưu tiên `location.state.returnTo` hoặc đường dẫn `to` cố định,
 *   tuyệt đối không gọi `navigate(-1)` mù quáng làm văng khỏi tab Ẩn danh / tab mở trực tiếp).
 */
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon';

/**
 * @param {Object} props
 * @param {string} props.to - Đường dẫn đích an toàn mặc định khi bấm Quay lại
 * @param {string} [props.label] - Nhãn trên nút bấm Quay lại
 * @param {Array<{ label: string, to?: string }>} [props.breadcrumbs] - Các nấc đường dẫn hiển thị bên phải
 * @param {boolean} [props.confirmBeforeLeave] - Cảnh báo nếu người dùng đang nhập dở biểu mẫu
 * @param {string} [props.confirmMessage] - Nội dung hỏi xác nhận trước khi rời trang
 */
import { confirmAction } from '../utils/confirmDialog';
export default function PageBackBar({
  to = '/',
  label = 'Quay lại trang trước',
  breadcrumbs = [],
  confirmBeforeLeave = false,
  confirmMessage = 'Bạn đang nhập dở thông tin trên biểu mẫu. Bạn có chắc muốn quay lại mà chưa lưu không?'
}) {
  const navigate = useNavigate();
  const location = useLocation();

  const targetHref =
    typeof location.state?.returnTo === 'string' && location.state.returnTo.startsWith('/')
      ? location.state.returnTo
      : to;

  const handleBack = async (event) => {
    event.preventDefault();
    if (confirmBeforeLeave && !(await confirmAction(confirmMessage))) {
      return;
    }
    navigate(targetHref);
  };

  return (
    <nav className="hn-page-back-bar" aria-label="Điều hướng quay lại">
      <a href={targetHref} className="hn-back-btn" onClick={handleBack}>
        <Icon name="arrowLeft" size={17} />
        <span>{label}</span>
      </a>

      {breadcrumbs.length > 0 && (
        <ol className="hn-breadcrumbs" aria-label="Vị trí trang hiện tại">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <li key={`${crumb.label}-${idx}`} className={isLast ? 'is-current' : ''}>
                {idx > 0 && (
                  <span className="hn-breadcrumb-sep" aria-hidden="true">
                    ›
                  </span>
                )}
                {crumb.to && !isLast ? (
                  <Link
                    to={crumb.to}
                    onClick={async (e) => {
                      if (!confirmBeforeLeave) return;
                      e.preventDefault();
                      if (await confirmAction(confirmMessage)) {
                        navigate(crumb.to);
                      }
                    }}
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span aria-current={isLast ? 'page' : undefined}>{crumb.label}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </nav>
  );
}

