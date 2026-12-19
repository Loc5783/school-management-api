/**
 * @fileoverview Bộ nén ảnh khuôn mặt tự động dưới 200KB chuẩn phần cứng Hikvision FDLib
 * ("No larger than 200 KB. JPG/JPEG") kèm tự căn khung chân dung & kiểm tra ánh sáng/tương phản.
 * - Chặn sớm tệp rỗng (0 byte), tệp quá lớn (> 25MB) hoặc sai định dạng không phải ảnh.
 * - Tự động cắt bớt rìa thừa nếu ảnh quá ngang/dọc (> 4:3) để khuôn mặt chiếm diện tích trung tâm rõ nét.
 * - Tự động chuẩn hóa khung chân dung (tối đa 720x720 px) và nén xuống <= 185KB Baseline JPEG.
 * - Đánh giá nhanh độ sáng & tương phản trên vùng trung tâm khuôn mặt để cảnh báo sớm ảnh tối/ngược sáng.
 */

const HIKVISION_SAFE_MAX_BYTES = 185 * 1024; // 185 KB (dưới ngưỡng cứng 200 KB của phần cứng Hikvision)
const MAX_RAW_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const IMAGE_DECODE_TIMEOUT_MS = 12000;

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    let settled = false;

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        URL.revokeObjectURL(url);
        reject(new Error('Quá thời gian đọc tệp ảnh. Vui lòng chọn ảnh định dạng JPG hoặc PNG chuẩn.'));
      }
    }, IMAGE_DECODE_TIMEOUT_MS);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(img);
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      reject(
        new Error(
          'Trình duyệt không thể đọc tệp ảnh này (tệp bị hỏng hoặc định dạng HEIC chưa hỗ trợ). Vui lòng chọn ảnh JPG/PNG hoặc chụp trực tiếp.'
        )
      );
    };

    img.src = url;
  });
}

function canvasToJpegBlob(canvas, quality = 0.86) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh sau khi nén.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Đánh giá nhanh độ sáng & độ tương phản vùng trung tâm khuôn mặt (60% vùng giữa ảnh)
 * để cảnh báo sớm nguy cơ máy Hikvision từ chối (`faceQuality` thấp do quá tối hoặc lóa ngược sáng).
 *
 * @param {CanvasRenderingContext2D} ctx - Ngữ cảnh Canvas 2D đã vẽ ảnh.
 * @param {number} width - Chiều rộng ảnh.
 * @param {number} height - Chiều cao ảnh.
 * @returns {{ qualityOk: boolean, qualityWarning: string, meanLuminance: number }}
 */
function analyzeCenterFaceLighting(ctx, width, height) {
  try {
    const rx = Math.round(width * 0.2);
    const ry = Math.round(height * 0.15);
    const rw = Math.max(16, Math.round(width * 0.6));
    const rh = Math.max(16, Math.round(height * 0.65));
    const { data } = ctx.getImageData(rx, ry, rw, rh);

    let sum = 0;
    let sumSq = 0;
    let samples = 0;
    // Lấy mẫu bước nhảy 16 byte (4 pixel/lần) để hoàn tất trong < 2ms
    for (let i = 0; i < data.length; i += 16) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      samples += 1;
    }
    if (!samples) return { qualityOk: true, qualityWarning: '', meanLuminance: 128 };

    const mean = sum / samples;
    const stdDev = Math.sqrt(Math.max(0, sumSq / samples - mean * mean));

    if (mean < 52) {
      return {
        qualityOk: false,
        qualityWarning: 'Ảnh hơi tối — máy chấm công có thể khó nhận diện. Nên chụp nơi đủ sáng mặt.',
        meanLuminance: Math.round(mean)
      };
    }
    if (mean > 236) {
      return {
        qualityOk: false,
        qualityWarning: 'Ảnh bị chói / ngược sáng mạnh — nên tránh đứng quay lưng vào cửa sổ sáng.',
        meanLuminance: Math.round(mean)
      };
    }
    if (stdDev < 20) {
      return {
        qualityOk: false,
        qualityWarning: 'Ảnh có độ tương phản thấp / hơi mờ — hãy giữ cố định camera để khuôn mặt rõ nét hơn.',
        meanLuminance: Math.round(mean)
      };
    }
    return { qualityOk: true, qualityWarning: '', meanLuminance: Math.round(mean) };
  } catch {
    return { qualityOk: true, qualityWarning: '', meanLuminance: 128 };
  }
}

/**
 * Nén 1 File hoặc Blob ảnh bất kỳ xuống chuẩn JPEG < 185KB (< 200KB) kèm chuỗi DataURL và đánh giá ánh sáng.
 *
 * @param {File|Blob} inputFile - Tệp hoặc Blob ảnh gốc từ Camera / Thiết bị.
 * @param {string} [customFileName] - Tên tệp đầu ra mong muốn.
 * @param {{ autoPortraitCrop?: boolean }} [options] - Tùy chọn tự cắt bớt rìa ảnh quá rộng/dài.
 */
export async function compressFaceImageUnder200KB(
  inputFile,
  customFileName = 'hikvision_face.jpg',
  options = {}
) {
  if (!inputFile) {
    throw new Error('Không tìm thấy tệp ảnh để xử lý.');
  }
  if (!inputFile.size || inputFile.size < 64) {
    throw new Error('Tệp ảnh bị rỗng (0 byte), vui lòng chọn ảnh khác.');
  }
  if (inputFile.size > MAX_RAW_UPLOAD_BYTES) {
    throw new Error('Tệp ảnh gốc vượt quá 25MB, vui lòng chọn ảnh dung lượng nhỏ hơn.');
  }
  if (inputFile.type && !String(inputFile.type).toLowerCase().startsWith('image/')) {
    throw new Error('Tệp đã chọn không phải là hình ảnh hợp lệ (chỉ chấp nhận JPG, PNG, WEBP).');
  }

  const originalSizeKB = Math.max(1, Math.round((inputFile.size / 1024) * 10) / 10);
  const img = await loadImageFromBlob(inputFile);
  const rawW = img.naturalWidth || img.width || 640;
  const rawH = img.naturalHeight || img.height || 640;

  // Tự động cắt gọn khung trung tâm nếu ảnh phong cảnh quá rộng (> 1.25) hoặc ảnh chụp màn hình quá dài
  let sx = 0;
  let sy = 0;
  let cropW = rawW;
  let cropH = rawH;
  if (options.autoPortraitCrop !== false) {
    if (rawW / rawH > 1.25) {
      cropW = Math.round(rawH * 1.05);
      sx = Math.round((rawW - cropW) / 2);
    } else if (rawH / rawW > 1.45) {
      cropH = Math.round(rawW * 1.25);
      sy = Math.max(0, Math.round((rawH - cropH) * 0.32));
    }
  }

  let maxDimension = 720;
  let quality = 0.88;
  let resultBlob = null;
  let finalW = cropW;
  let finalH = cropH;
  let lightingReport = { qualityOk: true, qualityWarning: '', meanLuminance: 128 };

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const scale = Math.min(1, maxDimension / Math.max(cropW, cropH));
    finalW = Math.max(220, Math.round(cropW * scale));
    finalH = Math.max(220, Math.round(cropH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = finalW;
    canvas.height = finalH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ xử lý khung vẽ ảnh (Canvas 2D).');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, finalW, finalH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, finalW, finalH);

    if (attempt === 0) {
      lightingReport = analyzeCenterFaceLighting(ctx, finalW, finalH);
    }

    resultBlob = await canvasToJpegBlob(canvas, quality);
    if (resultBlob && resultBlob.size <= HIKVISION_SAFE_MAX_BYTES) {
      break;
    }

    quality = Math.max(0.36, quality - 0.11);
    if (attempt >= 2) {
      maxDimension = Math.max(320, Math.round(maxDimension * 0.8));
    }
  }

  if (!resultBlob || resultBlob.size > 200 * 1024) {
    throw new Error('Không thể nén ảnh xuống dưới 200KB, vui lòng chọn ảnh chân dung khác rõ nét hơn.');
  }

  const baseName = String(customFileName || inputFile.name || 'face')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_');

  const finalFile = new File([resultBlob], `${baseName}_hik200kb.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now()
  });
  const dataUrl = await blobToDataUrl(finalFile);
  const compressedSizeKB = Math.max(1, Math.round((finalFile.size / 1024) * 10) / 10);

  return {
    file: finalFile,
    dataUrl,
    originalSizeKB,
    compressedSizeKB,
    width: finalW,
    height: finalH,
    qualityOk: lightingReport.qualityOk,
    qualityWarning: lightingReport.qualityWarning
  };
}
