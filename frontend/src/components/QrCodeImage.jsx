import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QrCodeImage({ value, size = 150, label = 'Mã QR', className = '' }) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let active = true;
    if (!value) {
      Promise.resolve().then(() => {
        if (active) setSrc('');
      });
      return () => {
        active = false;
      };
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F172A', light: '#FFFFFF' }
    })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setSrc('');
      });
    return () => {
      active = false;
    };
  }, [size, value]);

  if (!value) return null;

  if (!src) {
    return (
      <div
        aria-label="Đang tạo mã QR"
        style={{
          width: size,
          height: size,
          borderRadius: 10,
          background: '#FFFFFF',
          border: '1px dashed #CBD5E1',
          display: 'grid',
          placeItems: 'center',
          fontSize: 12,
          color: '#64748B',
          fontWeight: 600
        }}
      >
        Đang tạo QR...
      </div>
    );
  }

  return (
    <img
      className={`qr-code-image ${className}`.trim()}
      src={src}
      width={size}
      height={size}
      alt={label}
      style={{ display: 'block', borderRadius: 8, background: '#FFFFFF' }}
    />
  );
}
