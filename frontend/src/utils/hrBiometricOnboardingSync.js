/**
 * @fileoverview Điều phối lưu Ảnh khuôn mặt sinh trắc học chuẩn Hikvision (< 200KB JPEG)
 * và đẩy trực tiếp xuống Máy chấm công của phân hiệu ngay khi HR lưu hồ sơ Nhân sự.
 */

import {
  uploadBiometricFacePhoto,
  pushSingleBiometricPerson
} from '../api/timekeeping';
import {
  probeLocalConnectorHealth,
  pushRosterViaLocalConnector
} from '../services/localLanConnectorClient';

/**
 * Lưu ảnh khuôn mặt (< 200KB) cho nhân sự vừa tạo/cập nhật và đồng bộ xuống máy chấm công được chọn.
 *
 * @param {Object} params - Tham số đồng bộ khuôn mặt.
 * @param {string} params.employeeId - ID hồ sơ nhân sự trên MongoDB.
 * @param {string} [params.campus] - Tên phân hiệu của nhân sự.
 * @param {{ dataUrl: string, source?: string }} params.biometricCapture - Ảnh đã nén dưới 200KB.
 * @param {boolean} params.syncToDevice - Cờ bật đẩy khuôn mặt xuống máy chấm công.
 * @param {string} [params.targetDeviceId='ALL_CAMPUS'] - `'ALL_CAMPUS'` hoặc `_id` máy chấm công cụ thể.
 * @param {Array<Object>} [params.availableDevices=[]] - Danh sách máy chấm công của trường.
 * @returns {Promise<{ savedOnWeb: boolean, pushedCount: number, noticeSuffix: string }>}
 */
export async function syncEmployeeBiometricFaceOnSave({
  employeeId,
  campus = '',
  biometricCapture,
  syncToDevice = true,
  targetDeviceId = 'ALL_CAMPUS',
  availableDevices = []
}) {
  if (!employeeId || !biometricCapture?.dataUrl) {
    return { savedOnWeb: false, pushedCount: 0, noticeSuffix: '' };
  }

  // Bước 1: Lưu ảnh khuôn mặt chuẩn < 200KB lên hồ sơ sinh trắc học của nhân sự trên Server
  await uploadBiometricFacePhoto('EMPLOYEE', employeeId, {
    imageBase64: biometricCapture.dataUrl,
    source: biometricCapture.source || 'CAMERA'
  });

  if (!syncToDevice) {
    return {
      savedOnWeb: true,
      pushedCount: 0,
      noticeSuffix: ' (Đã lưu sẵn ảnh khuôn mặt chấm công chuẩn < 200KB).'
    };
  }

  // Bước 2: Xác định danh sách máy chấm công đích (theo máy chọn riêng hoặc toàn bộ máy của phân hiệu)
  const eligibleDevices = (Array.isArray(availableDevices) ? availableDevices : []).filter((dev) => {
    if (!dev || dev.enabled === false) return false;
    if (dev.syncTargetScope === 'STUDENT_ONLY') return false;
    if (targetDeviceId && targetDeviceId !== 'ALL_CAMPUS') {
      return String(dev._id) === String(targetDeviceId);
    }
    if (campus && dev.campus && dev.campus !== campus) return false;
    return true;
  });

  if (eligibleDevices.length === 0) {
    return {
      savedOnWeb: true,
      pushedCount: 0,
      noticeSuffix:
        ' (Đã lưu ảnh mặt < 200KB trên hệ thống; phân hiệu chưa gắn máy chấm công nên sẽ đồng bộ sau khi kết nối máy).'
    };
  }

  // Bước 3: Nếu máy tính HR đang bật Cầu nối LAN (127.0.0.1:18686), đẩy thẳng xuống phần cứng Hikvision trong LAN
  try {
    const bridgeHealth = await probeLocalConnectorHealth();
    if (bridgeHealth.online) {
      let pushedCount = 0;
      for (const dev of eligibleDevices) {
        await pushRosterViaLocalConnector(dev._id, {
          fastDelta: false,
          forceFullSync: true,
          subjectType: 'EMPLOYEE',
          subjectId: employeeId
        });
        pushedCount += 1;
      }
      return {
        savedOnWeb: true,
        pushedCount,
        noticeSuffix: ` (Đã nạp khuôn mặt < 200KB xuống ${pushedCount} máy chấm công thành công!).`
      };
    }

    // Dự phòng On-Premise: Backend nằm cùng mạng LAN với máy chấm công
    await pushSingleBiometricPerson('EMPLOYEE', employeeId);
    return {
      savedOnWeb: true,
      pushedCount: eligibleDevices.length,
      noticeSuffix: ' (Đã đẩy khuôn mặt < 200KB xuống máy chấm công!).'
    };
  } catch {
    return {
      savedOnWeb: true,
      pushedCount: 0,
      noticeSuffix:
        ' (Đã lưu sẵn ảnh mặt chuẩn < 200KB trên Web — mở mục Máy chấm công khi có Cầu nối LAN để đẩy xuống máy).'
    };
  }
}
