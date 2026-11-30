/**
 * Thanh điều hướng đồng bộ 3 hạng mục Phê duyệt Tài chính & Lương dành cho Hiệu trưởng.
 * Giúp Hiệu trưởng nhìn thấy bức tranh tổng thể và chuyển nhanh giữa:
 * 1) Học phí, Công nợ & Hoàn phí (/finance)
 * 2) Duyệt Bảng lương tháng (/payroll?tab=approvals)
 * 3) Duyệt Chi vận hành (/accounting/operating-expenses)
 */
import { useNavigate } from 'react-router-dom';
import Icon from './Icon';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { isVicePrincipal } from '../utils/roleWorkspaceConfig';
import { isRouteAllowedByTenant } from '../utils/tenantModules';

const APPROVAL_SECTIONS = [
  {
    key: 'finance',
    to: '/finance',
    icon: 'money',
    stepLabel: 'Mục 1 · Thu & Hoàn phí',
    title: 'Học phí, Công nợ & Hoàn phí',
    desc: 'Xem kết quả thu tháng, HS còn nợ & duyệt hoàn tiền'
  },
  {
    key: 'payroll',
    to: '/payroll?tab=approvals',
    icon: 'check',
    stepLabel: 'Mục 2 · Quỹ lương Nhân sự',
    title: 'Duyệt Bảng lương tháng',
    desc: 'Kiểm tra thực lĩnh & chốt duyệt lương nhân viên'
  },
  {
    key: 'expenses',
    to: '/accounting/operating-expenses',
    icon: 'card',
    stepLabel: 'Mục 3 · Chi phí Nhà trường',
    title: 'Duyệt Chi vận hành',
    desc: 'Xét duyệt điện, nước, sửa chữa & dịch vụ trường'
  }
];

/**
 * @param {Object} props
 * @param {'finance' | 'payroll' | 'expenses'} props.current - Phân hệ phê duyệt đang mở
 * @param {string} [props.badgeText] - Nhãn trạng thái tóm tắt cho phân hệ hiện tại (nếu có)
 */
export default function ExecutiveFinanceBar({ current, badgeText = '' }) {
  const navigate = useNavigate();
  const user = getStoredUser();
  const tenant = getStoredTenant();

  // NOTE: Chỉ hiển thị cho Hiệu trưởng (không hiển thị cho Phó Hiệu trưởng hay Kế toán)
  if (!user || user.role !== 'principal' || isVicePrincipal(user)) {
    return null;
  }

  const visibleItems = APPROVAL_SECTIONS.filter((item) => isRouteAllowedByTenant(item.to, tenant));
  if (visibleItems.length <= 1) {
    return null;
  }

  return (
    <nav className="exec-finance-switcher" aria-label="Điều hướng phê duyệt tài chính dành cho Hiệu trưởng">
      <div className="exec-finance-switcher-head">
        <div className="exec-finance-switcher-title">
          <span className="exec-finance-switcher-dot" aria-hidden="true" />
          <strong>Khu vực Giám sát & Phê duyệt Tài chính của Hiệu trưởng</strong>
          <span>Chọn từng mục bên dưới để kiểm tra số liệu và phê duyệt nhanh</span>
        </div>
        {badgeText ? <span className="exec-finance-switcher-pill">{badgeText}</span> : null}
      </div>

      <div className="exec-finance-switcher-grid">
        {visibleItems.map((item) => {
          const isActive = item.key === current;
          return (
            <button
              key={item.key}
              type="button"
              className={`exec-finance-switcher-item ${isActive ? 'is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                if (!isActive) navigate(item.to);
              }}
            >
              <span className="exec-finance-switcher-icon" aria-hidden="true">
                <Icon name={item.icon} size={20} />
              </span>
              <span className="exec-finance-switcher-copy">
                <small>{item.stepLabel}</small>
                <strong>{item.title}</strong>
                <span>{item.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

