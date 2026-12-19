/**
 * @fileoverview Hộp hướng dẫn & thao tác 1 chạm Quét Xuyên Dải Mạng (Khác lớp Wi-Fi / Modem / VLAN)
 * hiển thị ngay trong bảng kết quả quét khi dải mạng hiện tại chưa thấy máy hoặc phát hiện máy lệch lớp mạng.
 */

import { useState } from 'react';
import Icon from '../Icon';
import {
  COMMON_SCHOOL_SUBNET_PREFIXES,
  CROSS_SUBNET_AUTO_TOKEN,
  extractSubnetPrefix3
} from '../../utils/crossSubnetScanHelper';

/**
 * Hiển thị thanh bấm nhanh quét sang các dải mạng khác (`192.168.1.x`, `192.168.0.x`, `192.168.10.x`, `10.0.0.x`)
 * kèm hướng dẫn khắc phục thực tế khi máy tính và máy chấm công nằm khác Router / NAT.
 *
 * @param {Object} props - Thuộc tính component.
 * @param {string} props.subnetPrefix - Giá trị ô nhập dải mạng hiện tại.
 * @param {string[]} [props.scannedSubnets] - Các dải mạng vừa được quét xong.
 * @param {string[]} [props.connectorLanIps] - Địa chỉ IP LAN hiện tại của máy tính chạy Cầu nối.
 * @param {boolean} props.scanningLan - Cờ đang quét mạng.
 * @param {(overrideRange: string) => void} props.onQuickScanRange - Hàm kích hoạt quét dải chỉ định.
 * @param {() => void} [props.onOpenManualAdd] - Hàm mở form nhập tay IP máy chấm công (cho Admin).
 */
export default function CrossSubnetScanHintCard({
  subnetPrefix = '',
  scannedSubnets = [],
  connectorLanIps = [],
  scanningLan = false,
  onQuickScanRange,
  onOpenManualAdd
}) {
  const [showNetworkTips, setShowNetworkTips] = useState(false);

  const trimmedInput = String(subnetPrefix || '').trim();
  const isSingleIpQuery = /^\d{1,3}(\.\d{1,3}){3}$/.test(trimmedInput);
  const currentPcPrefix = extractSubnetPrefix3(connectorLanIps[0] || scannedSubnets[0] || '');

  const quickPrefixes = COMMON_SCHOOL_SUBNET_PREFIXES.filter((pref) => pref !== currentPcPrefix).slice(0, 4);

  return (
    <div
      style={{
        background: '#FFFDF7',
        padding: '14px 16px',
        borderRadius: 12,
        fontSize: 13.5,
        color: '#334155',
        lineHeight: 1.6,
        border: '1px solid #DFD3B6',
        display: 'flex',
        flexDirection: 'column',
        gap: 12
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 360px' }}>
          {isSingleIpQuery ? (
            <>
              Địa chỉ <strong>{trimmedInput}</strong> hiện không phản hồi (máy chấm công có thể đã đổi sang địa chỉ IP mới hoặc nằm ở lớp mạng Modem khác). Bạn hãy bấm <strong>Quét đa dải mạng</strong> bên dưới để tự tìm IP mới nhé.
            </>
          ) : (
            <>
              Chưa thấy máy chấm công trên các dải đã dò ({scannedSubnets.join(', ') || 'mạng hiện tại'}). Nếu máy tính đang bắt <strong>Wi-Fi cục phát phụ</strong>{connectorLanIps[0] ? ` (${connectorLanIps[0]})` : ''} còn máy chấm công cắm dây ở <strong>Modem chính / VLAN khác</strong>, bạn có thể bấm dò nhanh các dải khác ngay bên dưới:
            </>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="hik-btn hik-btn-primary hik-btn-sm"
            disabled={scanningLan}
            onClick={() => onQuickScanRange(CROSS_SUBNET_AUTO_TOKEN)}
            title="Tự động quét xuyên qua tất cả các dải Modem/Router phổ biến (192.168.1.x, 192.168.0.x, 192.168.2.x, 192.168.10.x, 10.0.0.x)"
          >
            <Icon name="radar" size={14} />
            <span>Quét đa dải mạng (Khác Modem / VLAN)</span>
          </button>
          {typeof onOpenManualAdd === 'function' && (
            <button
              type="button"
              className="hik-btn hik-btn-secondary hik-btn-sm"
              disabled={scanningLan}
              onClick={onOpenManualAdd}
            >
              <Icon name="plus" size={14} />
              <span>Nhập IP thủ công</span>
            </button>
          )}
        </div>
      </div>

      {/* Hàng nút bấm dò nhanh từng dải mạng cụ thể + mở hướng dẫn xử lý khác lớp mạng */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
          paddingTop: 10,
          borderTop: '1px dashed #E5DCC3'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12.5 }}>
          <span style={{ color: '#64748b', fontWeight: 600 }}>Dò nhanh dải khác:</span>
          {quickPrefixes.map((pref) => (
            <button
              key={pref}
              type="button"
              className="hik-btn hik-btn-secondary hik-btn-sm"
              style={{ padding: '4px 10px', fontSize: 12 }}
              disabled={scanningLan}
              onClick={() => onQuickScanRange(pref)}
            >
              {pref}.x
            </button>
          ))}
          <button
            type="button"
            className="hik-btn hik-btn-secondary hik-btn-sm"
            style={{ padding: '4px 10px', fontSize: 12 }}
            disabled={scanningLan}
            onClick={() => onQuickScanRange('192.0.0.64')}
            title="Địa chỉ IP mặc định xuất xưởng của máy Hikvision mới chưa đổi IP"
          >
            192.0.0.64 (Mặc định hãng)
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowNetworkTips((prev) => !prev)}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#1f6f3b',
            fontWeight: 600,
            fontSize: 12.5,
            cursor: 'pointer',
            padding: '2px 4px',
            textDecoration: 'underline'
          }}
        >
          {showNetworkTips ? 'Thu gọn hướng dẫn khác dải mạng ▲' : 'Vì sao khác dải bị chặn & cách xử lý triệt để? ▼'}
        </button>
      </div>

      {showNetworkTips && (
        <div
          style={{
            background: '#F6FBF4',
            border: '1px solid #CBE4C4',
            borderRadius: 10,
            padding: '11px 14px',
            fontSize: 12.8,
            color: '#1e293b',
            lineHeight: 1.55
          }}
        >
          <div>
            <strong>1. Máy tính ở Wi-Fi phụ (VD 192.168.2.x) — Máy chấm công ở Modem chính (VD 192.168.1.x):</strong> Chỉ cần bấm <strong>&ldquo;Quét đa dải mạng&rdquo;</strong> hoặc chọn <code>192.168.1.x</code> ở trên (hoặc gõ nhiều dải cách nhau dấu phẩy như <code>192.168.1, 192.168.0</code>) là kết nối và đồng bộ khuôn mặt được ngay.
          </div>
          <div style={{ marginTop: 6 }}>
            <strong>2. Ngược lại (Máy tính ở Modem chính 192.168.1.x nhưng Máy chấm công cắm sau cục Wi-Fi phụ 192.168.2.x):</strong> Tường lửa NAT của cục Wi-Fi phụ sẽ chặn chiều từ ngoài vào. <em>Cách xử lý chuẩn nhất:</em> Chuyển cục Wi-Fi phụ sang chế độ <strong>Access Point (AP / Bridge)</strong> hoặc cắm dây từ Modem vào cổng <strong>LAN</strong> (tắt DHCP phụ) để toàn trường gộp chung 1 dải mạng; hoặc mở <em>Inter-VLAN Routing (TCP 80/443)</em> nếu trường dùng Switch chia VLAN.
          </div>
          <div style={{ marginTop: 6 }}>
            <strong>3. Máy Hikvision mới khui hộp chưa đổi IP (192.0.0.64 / 192.168.1.64):</strong> Vào <em>Cài đặt Mạng (TCP/IP)</em> ngay trên màn hình cảm ứng của máy chấm công &rarr; bật <strong>DHCP (Tự động nhận IP)</strong> để máy tự nhận đúng dải mạng của trường.
          </div>
        </div>
      )}
    </div>
  );
}
