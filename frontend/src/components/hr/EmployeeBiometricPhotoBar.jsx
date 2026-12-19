/**
 * @fileoverview Thanh Chụp Camera trực tiếp, Chọn ảnh tự nén < 200KB và Chọn Máy chấm công
 * ngay bên trong Modal Thêm / Cập nhật Nhân sự.
 */

import Icon from '../Icon';
import { compressFaceImageUnder200KB } from '../../utils/facePhotoCompressor';

/**
 * Hiển thị thanh thao tác ảnh nhân sự 2-trong-1 (Ảnh thẻ hồ sơ + Ảnh quét mặt máy chấm công < 200KB).
 *
 * @param {Object} props - Thuộc tính điều khiển từ `EmployeeManagement`.
 * @param {Object|null} props.biometricCapture - Dữ liệu ảnh đã nén `{ file, dataUrl, compressedSizeKB, originalSizeKB, qualityWarning, source }`.
 * @param {boolean} props.compressingPhoto - Cờ đang nén ảnh dưới 200KB.
 * @param {Function} props.setCompressingPhoto - Cập nhật cờ đang nén.
 * @param {Function} props.onOpenCameraModal - Mở `BiometricFaceCameraModal` chụp trực tiếp qua Webcam / ĐT.
 * @param {Function} props.onApplyCompressedPhoto - Nhận kết quả ảnh đã nén dưới 200KB.
 * @param {Function} props.onPhotoError - Báo lỗi nếu tệp ảnh hỏng.
 * @param {boolean} props.syncToAttendanceDevice - Cờ bật đồng bộ khuôn mặt lên máy chấm công khi lưu.
 * @param {Function} props.setSyncToAttendanceDevice - Bật/tắt đồng bộ lên máy chấm công.
 * @param {string} props.targetAttendanceDeviceId - ID máy chấm công đích (`ALL_CAMPUS` hoặc `_id` máy).
 * @param {Function} props.setTargetAttendanceDeviceId - Chọn máy chấm công đích.
 * @param {Array<Object>} [props.attendanceDevices=[]] - Danh sách máy chấm công khả dụng của trường.
 * @param {string} [props.selectedCampus=''] - Phân hiệu đang chọn trên biểu mẫu.
 */
export default function EmployeeBiometricPhotoBar({
  biometricCapture,
  compressingPhoto = false,
  setCompressingPhoto,
  onOpenCameraModal,
  onApplyCompressedPhoto,
  onPhotoError,
  syncToAttendanceDevice,
  setSyncToAttendanceDevice,
  targetAttendanceDeviceId,
  setTargetAttendanceDeviceId,
  attendanceDevices = [],
  selectedCampus = ''
}) {
  const usableDevices = (Array.isArray(attendanceDevices) ? attendanceDevices : []).filter(
    (d) => d && d.enabled !== false && d.syncTargetScope !== 'STUDENT_ONLY'
  );

  const handleFileChange = async (e) => {
    const rawFile = e.target.files?.[0] || null;
    e.target.value = '';
    if (!rawFile) return;

    setCompressingPhoto?.(true);
    try {
      const compressed = await compressFaceImageUnder200KB(rawFile, rawFile.name || 'staff_face.jpg');
      onApplyCompressedPhoto?.({
        ...compressed,
        source: 'UPLOAD'
      });
    } catch (err) {
      onPhotoError?.(err?.message || 'Không thể nén ảnh xuống dưới 200KB.');
    } finally {
      setCompressingPhoto?.(false);
    }
  };

  return (
    <div
      className="form-wide"
      style={{
        padding: '9px 12px',
        borderRadius: 12,
        background: '#F7FBF3',
        border: '1px solid #CBE4C0',
        display: 'flex',
        flexDirection: 'column',
        gap: 8
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <strong style={{ fontSize: 12.8, color: '#163A24' }}>
            Ảnh thẻ &amp; Khuôn mặt chấm công:
          </strong>
          {biometricCapture ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '2px 9px',
                borderRadius: 999,
                background: '#dcfce7',
                border: '1px solid #86efac',
                color: '#15803d',
                fontSize: 11.8,
                fontWeight: 700
              }}
            >
              ✓ Đã nén chuẩn &lt; 200KB ({biometricCapture.compressedSizeKB} KB)
            </span>
          ) : (
            <span style={{ fontSize: 12, color: '#52616E' }}>
              Tự động cắt khung &amp; bóp dung lượng &lt; 200KB chuẩn máy Hikvision
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <button
            type="button"
            data-no-progress="true"
            className="button button-primary"
            disabled={compressingPhoto}
            onClick={onOpenCameraModal}
            style={{ minHeight: 33, padding: '0 11px', fontSize: 12.3 }}
          >
            <Icon name="camera" size={14} /> Chụp Camera
          </button>

          <label
            className="button button-secondary"
            style={{
              margin: 0,
              minHeight: 33,
              padding: '0 11px',
              fontSize: 12.3,
              cursor: compressingPhoto ? 'wait' : 'pointer'
            }}
          >
            <Icon name="upload" size={14} />{' '}
            {compressingPhoto ? 'Đang nén <200KB...' : biometricCapture ? 'Đổi ảnh từ máy' : 'Chọn ảnh thẻ'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              disabled={compressingPhoto}
              onChange={handleFileChange}
            />
          </label>
        </div>
      </div>

      {biometricCapture?.qualityWarning && (
        <div
          style={{
            padding: '5px 9px',
            borderRadius: 8,
            background: '#fffbeb',
            border: '1px solid #fcd34d',
            color: '#92400e',
            fontSize: 11.8
          }}
        >
          <strong>Lưu ý ánh sáng:</strong> {biometricCapture.qualityWarning}
        </div>
      )}

      {/* Hàng tùy chọn đẩy khuôn mặt trực tiếp lên Máy chấm công ngay khi Lưu */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          paddingTop: 6,
          borderTop: '1px dashed #D7E8CE',
          fontSize: 12.3
        }}
      >
        <label
          style={{
            display: 'inline-flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 7,
            margin: 0,
            cursor: 'pointer',
            fontWeight: 700,
            color: '#1E462A'
          }}
        >
          <input
            type="checkbox"
            checked={Boolean(syncToAttendanceDevice)}
            onChange={(e) => setSyncToAttendanceDevice?.(e.target.checked)}
            style={{ width: 15, height: 15, minHeight: 15, margin: 0, accentColor: '#1F7337' }}
          />
          <span>Đẩy khuôn mặt (&lt; 200KB) lên Máy chấm công khi lưu hồ sơ</span>
        </label>

        {syncToAttendanceDevice && (
          <select
            value={targetAttendanceDeviceId}
            onChange={(e) => setTargetAttendanceDeviceId?.(e.target.value)}
            aria-label="Chọn máy chấm công đồng bộ khuôn mặt"
            style={{
              minHeight: 30,
              height: 30,
              padding: '0 26px 0 9px',
              fontSize: 12,
              borderRadius: 8,
              maxWidth: 290,
              background: '#ffffff'
            }}
          >
            <option value="ALL_CAMPUS">
              Tất cả máy của {selectedCampus || 'phân hiệu'} (
              {
                usableDevices.filter((d) => !selectedCampus || !d.campus || d.campus === selectedCampus)
                  .length
              }{' '}
              máy)
            </option>
            {usableDevices.map((dev) => (
              <option key={dev._id} value={dev._id}>
                {dev.name} ({dev.host} · {dev.campus || 'Toàn trường'})
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
