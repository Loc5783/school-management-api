import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';

const LEGAL_TABS = [
  { id: 'terms', label: 'Điều khoản SaaS & Sở hữu' },
  { id: 'privacy', label: 'Bảo vệ Dữ liệu & Trẻ em (NĐ 356/2025)' },
  { id: 'security', label: 'Lưu trữ Chứng từ & An toàn' }
];

/**
 * Hộp thoại công bố minh bạch Điều khoản Sử dụng Dịch vụ Phần mềm (SaaS),
 * Thỏa thuận Xử lý Dữ liệu Cá nhân & Trẻ em (Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15, Nghị định 356/2025/NĐ-CP, Luật Trẻ em 2016)
 * và Chính sách Lưu trữ Chứng từ – An toàn Thông tin.
 *
 * @param {object} props
 * @param {boolean} props.isOpen - Trạng thái hiển thị hộp thoại
 * @param {() => void} props.onClose - Hàm đóng hộp thoại
 * @param {'terms'|'privacy'|'security'} [props.initialTab='terms'] - Tab mở mặc định
 * @param {string} [props.systemName] - Tên thương hiệu nền tảng hiện hành
 * @param {string} [props.supportEmail] - Hòm thư hỗ trợ pháp lý & kỹ thuật
 */
export default function LegalComplianceModal({
  isOpen,
  onClose,
  initialTab = 'terms',
  systemName = 'Kindexa – Nền tảng Quản lý Mầm non Đa cơ sở',
  supportEmail = 'support@kindexa.edu.vn'
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'terms');
  const [prevOpen, setPrevOpen] = useState(isOpen);
  const closeBtnRef = useRef(null);

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setActiveTab(initialTab || 'terms');
    }
  }

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement;
    document.body.style.overflow = 'hidden';
    // Đưa focus vào hộp thoại để người dùng bàn phím / trình đọc màn hình thao tác ngay; trả focus khi đóng.
    window.requestAnimationFrame(() => closeBtnRef.current?.focus());
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(15, 23, 42, 0.48)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="hn-legal-modal-title"
        style={{
          width: '100%',
          maxWidth: '780px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#FFFDF7',
          border: '1px solid #DFD3B6',
          borderRadius: '20px',
          boxShadow: '0 24px 56px rgba(27, 42, 56, 0.22)',
          overflow: 'hidden'
        }}
      >
        {/* Đầu trang */}
        <div
          style={{
            padding: '18px 22px',
            background: 'linear-gradient(135deg, #EFFBD9 0%, #FFFDF6 62%, #FAF3DF 100%)',
            borderBottom: '1px solid #DFD3B6',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '14px'
          }}
        >
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <span
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: '#E8F7EA',
                border: '1px solid #BFE3C6',
                color: '#1B6B32',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Icon name="shield" size={20} />
            </span>
            <div>
              <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#1B6B32', letterSpacing: '0.04em' }}>
                KHUNG PHÁP LÝ VẬN HÀNH DỊCH VỤ PHẦN MỀM (SAAS)
              </div>
              <h2 id="hn-legal-modal-title" style={{ margin: '2px 0 0', fontSize: '20px', fontWeight: 800, color: '#1B2A38' }}>
                Điều khoản Sử dụng &amp; Chính sách Bảo vệ Dữ liệu Cá nhân
              </h2>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ pháp lý"
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              border: '1px solid #DFD3B6',
              background: '#FFFDF7',
              color: '#475569',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {/* Thanh chuyển tab đồng bộ tông xanh lá */}
        <div
          role="tablist"
          style={{
            display: 'flex',
            gap: '8px',
            padding: '10px 22px',
            background: '#FAF3DF',
            borderBottom: '1px solid #E6DEC8',
            flexWrap: 'wrap'
          }}
        >
          {LEGAL_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  padding: '9px 15px',
                  borderRadius: '10px',
                  fontSize: '14px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: isActive ? '1px solid #1B6B32' : '1px solid transparent',
                  background: isActive ? '#237B3D' : 'transparent',
                  color: isActive ? '#FFFFFF' : '#2C3E50',
                  transition: 'all 0.15s ease'
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Nội dung chi tiết */}
        <div
          style={{
            padding: '20px 24px',
            overflowY: 'auto',
            color: '#1E293B',
            fontSize: '15px',
            lineHeight: 1.7,
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}
        >
          {activeTab === 'terms' && (
            <>
              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#EFFBD9', border: '1px solid #C5E4B3' }}>
                <strong style={{ color: '#1B6B32' }}>1. Bản quyền phần mềm &amp; Phạm vi cấp quyền thuê bao (SaaS):</strong>
                <p style={{ margin: '4px 0 0' }}>
                  <strong>{systemName}</strong> là phần mềm thương mại độc quyền được cung cấp theo mô hình cho thuê dịch vụ phần mềm
                  (Software-as-a-Service). Mỗi Cơ sở giáo dục mầm non (&ldquo;Nhà trường&rdquo;) được cấp quyền truy cập không gian làm việc
                  riêng biệt theo thời hạn và danh mục phân hệ (Add-on) ghi nhận trên hợp đồng thuê bao. Nghiêm cấm sao chép trái phép,
                  dịch ngược mã nguồn hoặc sử dụng hệ thống vào mục đích vi phạm pháp luật Việt Nam.
                </p>
              </div>

              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#FAF5E6', border: '1px solid #E5DAC0' }}>
                <strong style={{ color: '#1B2A38' }}>2. Quyền sở hữu dữ liệu độc lập của từng Nhà trường:</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                  <li>
                    <strong>Nhà trường giữ 100% quyền sở hữu</strong> đối với toàn bộ dữ liệu học sinh, phụ huynh, nhân sự, học phí,
                    thực đơn dinh dưỡng và chứng từ phát sinh trong mã định danh trường (<code>tenantId</code>) của mình.
                  </li>
                  <li>
                    Hệ thống áp dụng kiến trúc cách ly dữ liệu đa cơ sở ở tầng cơ sở dữ liệu và tầng xác thực phiên, đảm bảo các trường
                    hoàn toàn tách biệt, không thể xem hoặc truy vấn chéo dữ liệu của nhau.
                  </li>
                  <li>
                    Khi kết thúc hợp đồng thuê bao, Nhà trường được quyền xuất toàn bộ dữ liệu hồ sơ, bảng công và báo cáo tài chính
                    ra định dạng tiêu chuẩn (Excel/CSV/PDF) trước khi đóng không gian lưu trữ theo thỏa thuận thanh lý.
                  </li>
                </ul>
              </div>

              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#FAF5E6', border: '1px solid #E5DAC0' }}>
                <strong style={{ color: '#1B2A38' }}>3. Trách nhiệm tài khoản &amp; Phân quyền nội bộ:</strong>
                <p style={{ margin: '4px 0 0' }}>
                  Quản trị viên Nhà trường chịu trách nhiệm cấp đúng vai trò công việc (Ban Giám hiệu, Giáo viên, Kế toán, Nhân sự,
                  Đầu bếp, Bảo vệ, Phụ huynh), bàn giao mật khẩu ban đầu an toàn và thu hồi quyền truy cập ngay khi nhân sự thôi việc
                  hoặc trẻ thôi học.
                </p>
              </div>
            </>
          )}

          {activeTab === 'privacy' && (
            <>
              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#EFFBD9', border: '1px solid #C5E4B3' }}>
                <strong style={{ color: '#1B6B32' }}>
                  1. Phân định vai trò theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15, Nghị định 356/2025/NĐ-CP &amp; Luật Trẻ em 2016:
                </strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                  <li>
                    <strong>Nhà trường (Bên Kiểm soát Dữ liệu cá nhân):</strong> Quyết định mục đích, phạm vi thu thập hồ sơ trẻ em,
                    thông tin phụ huynh/người đón hộ và hồ sơ nhân sự; chịu trách nhiệm thông báo minh bạch và lưu giữ bằng chứng đồng ý hợp pháp
                    của Cha, Mẹ hoặc Người giám hộ đối với trẻ em theo <strong>Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15</strong>,{' '}
                    <strong>Nghị định 356/2025/NĐ-CP</strong> và <strong>Điều 21 Luật Trẻ em 2016</strong>.
                  </li>
                  <li>
                    <strong>Đơn vị vận hành nền tảng SaaS (Bên Xử lý Dữ liệu cá nhân):</strong> Chỉ lưu trữ và xử lý dữ liệu tự động
                    theo đúng cấu hình nghiệp vụ của Nhà trường; tuyệt đối không khai thác thương mại, không bán hoặc chia sẻ dữ liệu
                    của trẻ em và phụ huynh cho bên thứ ba.
                  </li>
                </ul>
              </div>

              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#FAF5E6', border: '1px solid #E5DAC0' }}>
                <strong style={{ color: '#1B2A38' }}>2. Xử lý Dữ liệu Cá nhân Nhạy cảm (Sinh trắc học &amp; Y tế học đường):</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                  <li>
                    <strong>Sinh trắc học khuôn mặt (chỉ dành cho Nhân sự) &amp; Thẻ từ điểm danh Học sinh:</strong> Ảnh nhận diện khuôn mặt
                    chấm công (&lt; 200KB) chỉ thu thập đối với Cán bộ / Giáo viên / Nhân viên khi có xác nhận đồng thuận của người lao động.
                    Hệ thống <strong>không thu thập sinh trắc học khuôn mặt học sinh</strong>; trẻ mầm non chỉ sử dụng thẻ từ RFID hoặc điểm danh trực tiếp tại lớp.
                  </li>
                  <li>
                    <strong>Thông tin dị ứng thực phẩm, bệnh lý nền &amp; thẻ BHYT:</strong> Chỉ hiển thị giới hạn cho Ban Giám hiệu,
                    Giáo viên phụ trách lớp, Y tế và Bếp ăn bán trú nhằm phòng ngừa rủi ro dị ứng suất ăn và sơ cứu kịp thời cho trẻ.
                  </li>
                  <li>
                    <strong>Thông tin người được ủy quyền đón trẻ (Họ tên, SĐT &amp; CCCD đối chiếu):</strong> Dùng duy nhất để xác minh nhân thân bàn giao trẻ an toàn
                    tại cổng và lớp học.
                  </li>
                </ul>
              </div>

              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#FAF5E6', border: '1px solid #E5DAC0' }}>
                <strong style={{ color: '#1B2A38' }}>3. Quyền của Cha/Mẹ/Người giám hộ &amp; Chủ thể dữ liệu:</strong>
                <p style={{ margin: '4px 0 0' }}>
                  Phụ huynh và nhân sự có quyền tra cứu hồ sơ của con/cá nhân, gửi yêu cầu đính chính thông tin trực tiếp trên Cổng Phụ huynh,
                  hoặc (đối với nhân sự) đề nghị Nhà trường rút lại sự đồng ý sử dụng ảnh khuôn mặt chấm công để chuyển sang chấm công thẻ từ/thủ công
                  theo quy định của Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP.
                </p>
              </div>
            </>
          )}

          {activeTab === 'security' && (
            <>
              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#EFFBD9', border: '1px solid #C5E4B3' }}>
                <strong style={{ color: '#1B6B32' }}>1. Tuân thủ quy định Kế toán &amp; An toàn Bếp ăn Bán trú:</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                  <li>
                    <strong>Chứng từ học phí, thu chi &amp; bảng lương:</strong> Hỗ trợ khóa kỳ kế toán tháng (<code>AccountingPeriod</code>)
                    chống sửa ngược số liệu sau khi chốt sổ, phục vụ lưu trữ chứng từ kế toán theo Luật Kế toán Việt Nam.
                  </li>
                  <li>
                    <strong>Nhật ký lưu mẫu thức ăn 24 giờ:</strong> Theo dõi thời điểm lấy mẫu, người lưu mẫu, nhiệt độ bảo quản và thời điểm
                    hủy mẫu đủ 24h bám sát quy chế kiểm thực ba bước của Bộ Y tế (QĐ 1246/QĐ-BYT).
                  </li>
                </ul>
              </div>

              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#FAF5E6', border: '1px solid #E5DAC0' }}>
                <strong style={{ color: '#1B2A38' }}>2. Biện pháp Bảo mật Kỹ thuật &amp; Kiểm toán Truy cập:</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                  <li>
                    Mật khẩu được băm một chiều (<code>bcrypt</code>); token phiên làm việc có cơ chế thu hồi tức thời (<code>authVersion</code>)
                    ngay khi đổi mật khẩu hoặc khóa tài khoản.
                  </li>
                  <li>
                    Mọi thao tác nhạy cảm (duyệt lương, điều chỉnh công nợ, chuyển lớp, xuất dữ liệu) và mọi phiên hỗ trợ kỹ thuật của
                    Quản trị nền tảng đều bắt buộc ghi nhận lý do vào Nhật ký Kiểm toán (<code>AuditLog</code> / <code>PlatformAuditLog</code>).
                  </li>
                </ul>
              </div>
            </>
          )}
        </div>

        {/* Chân trang */}
        <div
          style={{
            padding: '14px 22px',
            background: '#FAF3DF',
            borderTop: '1px solid #DFD3B6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap'
          }}
        >
          <span style={{ fontSize: '14px', color: '#334155' }}>
            Liên hệ hỗ trợ pháp lý &amp; bảo vệ dữ liệu:{' '}
            <a href={`mailto:${supportEmail}`} style={{ color: '#1B6B32', fontWeight: 700 }}>
              {supportEmail}
            </a>
          </span>
          <button type="button" className="button button-primary" onClick={onClose}>
            Đã hiểu &amp; Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

