/**
 * @fileoverview Trường tải lên / chụp ảnh chân dung Người đón ủy quyền dành cho Phụ huynh (`UI-11`).
 * Tự động thu phóng & nén ảnh trên trình duyệt xuống kích thước gọn nhẹ (`<= 320×320`, JPEG ~30–50KB)
 * để Phụ huynh không phải tự nhập đường dẫn `https://...` thủ công.
 */

import { useRef, useState } from 'react';
import Icon from '../Icon';

const MAX_PORTRAIT_DIM = 320;

const compressImageFileToDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh đã chọn.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Định dạng ảnh không hợp lệ.'));
      img.onload = () => {
        const scale = Math.min(1, MAX_PORTRAIT_DIM / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

export default function PickerPortraitUploadField({ photoURL = '', onChange, disabled = false }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const handleSelectFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrMsg('Vui lòng chọn tệp hình ảnh (JPG, PNG, WEBP).');
      return;
    }
    setBusy(true);
    setErrMsg('');
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file);
      onChange?.(compressedDataUrl);
    } catch (err) {
      setErrMsg(err.message || 'Không thể xử lý ảnh chân dung.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1E293B' }}>
        Ảnh chân dung nhận diện (tùy chọn)
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {photoURL && (
          <img
            src={photoURL}
            alt="Ảnh người đón"
            style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', border: '1px solid #CBD5E1' }}
          />
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          disabled={disabled || busy}
          style={{ display: 'none' }}
          onChange={handleSelectFile}
        />
        <button
          type="button"
          className="button button-secondary"
          disabled={disabled || busy}
          style={{ minHeight: 38, padding: '0 12px', fontSize: 12.5 }}
          onClick={() => fileRef.current?.click()}
        >
          <Icon name="camera" size={15} />
          <span>{busy ? 'Đang nén ảnh...' : photoURL ? 'Đổi ảnh từ máy / camera' : 'Chọn ảnh từ máy / chụp ảnh'}</span>
        </button>
        {photoURL && (
          <button
            type="button"
            className="button button-secondary"
            disabled={disabled || busy}
            style={{ minHeight: 38, padding: '0 10px', fontSize: 12 }}
            onClick={() => onChange?.('')}
          >
            Xóa ảnh
          </button>
        )}
      </div>
      {errMsg && <small style={{ color: '#B91C1C', fontWeight: 700 }}>{errMsg}</small>}
    </div>
  );
}
