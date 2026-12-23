/**
 * Khối nhập thông tin bằng chứng Đồng thuận Xử lý Dữ liệu Trẻ em của Cha/Mẹ/Người giám hộ — [P0-7].
 * Tách rõ: Người đồng ý, Quan hệ với trẻ, Hình thức đồng thuận, Thời điểm ký & Tệp/Mã bằng chứng.
 */
import DatePickerInput from '../ui/DatePickerInput';

export default function ParentalConsentFields({
  consented,
  onToggleConsented,
  details,
  onChangeDetails,
  fallbackGuardianName = '',
  fallbackRelationship = 'mother'
}) {
  const value = details || {};
  const update = (patch) => onChangeDetails?.({ ...value, ...patch });

  return (
    <div
      className="form-wide"
      style={{
        padding: '12px 14px',
        borderRadius: 12,
        background: consented ? '#EFFBD9' : '#FFFBEB',
        border: consented ? '1px solid #C5E4B3' : '1px solid #FCD34D',
        color: '#1E293B'
      }}
    >
      <label
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: 10,
          fontSize: 13,
          lineHeight: 1.55,
          cursor: 'pointer',
          margin: 0
        }}
      >
        <input
          type="checkbox"
          checked={Boolean(consented)}
          onChange={(e) => {
            const next = e.target.checked;
            onToggleConsented?.(next);
            if (next && !value.guardianName && fallbackGuardianName) {
              update({
                guardianName: fallbackGuardianName,
                guardianRelationship: value.guardianRelationship || fallbackRelationship || 'mother'
              });
            }
          }}
          style={{ width: 'auto', marginTop: 3, accentColor: '#237B3D' }}
        />
        <span>
          <strong>
            Đã thu bằng chứng đồng ý của Cha/Mẹ/Người giám hộ (Luật 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP):
          </strong>{' '}
          {consented
            ? 'Ghi nhận rõ họ tên người giám hộ đồng ý, hình thức và thời điểm ký bên dưới.'
            : 'Bỏ tích nếu nhà trường mới tiếp nhận thông tin tạm và chưa thu phiếu ký đồng thuận (hồ sơ sẽ mang trạng thái "Chưa thu bằng chứng").'}
        </span>
      </label>

      {consented && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 10,
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px dashed #B5D99C'
          }}
        >
          <label style={{ fontSize: 12.5, fontWeight: 700 }}>
            Họ tên Cha/Mẹ/Người giám hộ đồng ý *
            <input
              required
              value={value.guardianName ?? fallbackGuardianName}
              onChange={(e) => update({ guardianName: e.target.value })}
              placeholder="VD: Nguyễn Thị Lan (Mẹ bé)"
            />
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 700 }}>
            Quan hệ với trẻ *
            <select
              value={value.guardianRelationship || fallbackRelationship || 'mother'}
              onChange={(e) => update({ guardianRelationship: e.target.value })}
            >
              <option value="mother">Mẹ</option>
              <option value="father">Bố</option>
              <option value="guardian">Người giám hộ hợp pháp</option>
            </select>
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 700 }}>
            Hình thức đồng thuận *
            <select
              value={value.consentMethod || 'paper_enrollment_form'}
              onChange={(e) => update({ consentMethod: e.target.value })}
            >
              <option value="paper_enrollment_form">Phiếu nhập học bản giấy có chữ ký</option>
              <option value="parent_portal_online">Phụ huynh xác nhận trên Cổng Phụ huynh</option>
              <option value="electronic_signature">Biên bản / Chữ ký điện tử</option>
            </select>
          </label>

          <label style={{ fontSize: 12.5, fontWeight: 700 }}>
            Ngày ký đồng thuận
            <DatePickerInput
              value={value.consentedDate || ''}
              onChange={(e) => update({ consentedDate: e.target.value })}
            />
          </label>

          <label className="form-wide" style={{ fontSize: 12.5, fontWeight: 700 }}>
            Liên kết / Mã lưu trữ tệp bằng chứng (URL ảnh chụp phiếu hoặc mã hồ sơ giấy)
            <input
              value={value.evidenceFileUrl || ''}
              onChange={(e) => update({ evidenceFileUrl: e.target.value })}
              placeholder="VD: https://.../phieu-dong-thuan-26270001.pdf hoặc Hồ sơ tủ A2-01"
            />
          </label>
        </div>
      )}
    </div>
  );
}
