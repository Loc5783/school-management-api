/**
 * @fileoverview Bộ điều phối Quét Xuyên Dải Mạng (Cross-Subnet / Cross-Router Discovery) cho Máy chấm công Hikvision.
 *
 * Giải quyết bài toán thực tế tại các trường học Việt Nam:
 * - Máy tính văn phòng thường bắt Wi-Fi cục phát phụ (ví dụ `192.168.2.x`), trong khi Máy chấm công ở cổng
 *   lại cắm dây LAN trực tiếp vào Modem chính của nhà mạng (`192.168.1.x` hoặc `192.168.0.x`), hoặc trường chia nhiều VLAN (`192.168.10.x`, `10.0.0.x`).
 * - Giao thức UDP Multicast SADP bị chặn tại cục phát Wi-Fi phụ, nhưng kết nối TCP (`80`, `443`, `8080`) từ lớp mạng con
 *   đi lên lớp mạng Modem cha hoặc giữa các VLAN được định tuyến vẫn thông hoàn toàn.
 * - Tệp này tách danh sách đa dải mạng và tự động quét mở rộng sang các lớp mạng Modem/Router phổ biến
 *   ngay cả khi máy tính trường đang chạy Bộ kết nối `v2.3.0` mà không bắt cài đặt lại.
 */

// Các dải mạng Modem nhà mạng (Viettel/VNPT/FPT) & VLAN trường học phổ biến nhất theo thứ tự ưu tiên
export const COMMON_SCHOOL_SUBNET_PREFIXES = Object.freeze([
  '192.168.1',
  '192.168.0',
  '192.168.2',
  '192.168.10',
  '192.168.100',
  '10.0.0'
]);

export const CROSS_SUBNET_AUTO_TOKEN = 'AUTO_MULTI_SUBNET';

const PRIVATE_OR_FACTORY_PREFIX_REGEX =
  /^(10\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}|192\.168\.\d{1,3}|192\.0\.0)$/;

/**
 * Trích xuất tiền tố 3 cụm đầu (`a.b.c`) từ địa chỉ IPv4 hoặc chuỗi dải mạng.
 *
 * @param {string} rawIpOrRange - Chuỗi IP hoặc dải mạng (VD: `192.168.2.147` hoặc `192.168.2.1 - 192.168.2.254`).
 * @returns {string} Tiền tố 3 octet (VD: `192.168.2`) hoặc chuỗi rỗng nếu không khớp.
 */
export function extractSubnetPrefix3(rawIpOrRange = '') {
  const match = String(rawIpOrRange || '').trim().match(/\b(\d{1,3}\.\d{1,3}\.\d{1,3})(?:\.\d{1,3})?\b/);
  if (!match) return '';
  const candidate = match[1];
  return PRIVATE_OR_FACTORY_PREFIX_REGEX.test(candidate) ? candidate : '';
}

/**
 * Phân tách ô nhập dải mạng của người dùng hỗ trợ nhập nhiều dải cách nhau dấu phẩy / chấm phẩy
 * (ví dụ: `192.168.1, 192.168.0, 192.168.10.1-50` hoặc từ khóa `AUTO_MULTI_SUBNET`).
 *
 * @param {string} rawInput - Chuỗi người dùng nhập trên thanh dò tìm.
 * @returns {{ isMultiAll: boolean, targets: string[] }} Danh sách từng mục tiêu quét hợp lệ.
 */
export function parseSubnetScanTargets(rawInput = '') {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { isMultiAll: false, targets: [] };
  }
  if (trimmed.toUpperCase() === CROSS_SUBNET_AUTO_TOKEN) {
    return { isMultiAll: true, targets: [...COMMON_SCHOOL_SUBNET_PREFIXES] };
  }

  const parts = trimmed
    .split(/[,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  return {
    isMultiAll: false,
    targets: Array.from(new Set(parts))
  };
}

/**
 * Xây dựng danh sách các dải mạng lân cận / Modem gốc cần tự động quét mở rộng
 * khi dải mạng trực tiếp của máy tính (`lanIps`) trả về 0 máy chấm công.
 *
 * @param {Object} params - Tham số đầu vào.
 * @param {string[]} [params.localLanIps] - Danh sách IPv4 của card mạng máy tính (VD: `['192.168.2.147']`).
 * @param {string[]} [params.alreadyScannedSubnets] - Nhãn các dải vừa quét xong ở lượt đầu.
 * @param {string[]} [params.knownDeviceHosts] - Địa chỉ IP các máy chấm công trường từng lưu (nếu có).
 * @param {number} [params.maxFallbackSubnets=3] - Số dải tối đa tự động quét mở rộng để đảm bảo tốc độ (< 12s).
 * @returns {string[]} Danh sách tiền tố 3 cụm (`['192.168.1', '192.168.0', ...]`) chưa được quét.
 */
export function buildCrossSubnetFallbackPrefixes({
  localLanIps = [],
  alreadyScannedSubnets = [],
  knownDeviceHosts = [],
  maxFallbackSubnets = 3
} = {}) {
  const alreadySet = new Set();
  for (const label of alreadyScannedSubnets) {
    const pref = extractSubnetPrefix3(label);
    if (pref) alreadySet.add(pref);
  }
  for (const ip of localLanIps) {
    const pref = extractSubnetPrefix3(ip);
    if (pref && alreadyScannedSubnets.length > 0) {
      alreadySet.add(pref);
    }
  }

  const orderedCandidates = [];
  const pushUnique = (pref) => {
    if (pref && PRIVATE_OR_FACTORY_PREFIX_REGEX.test(pref) && !alreadySet.has(pref) && !orderedCandidates.includes(pref)) {
      orderedCandidates.push(pref);
    }
  };

  // 1. Ưu tiên cao nhất: Dải mạng của các máy chấm công trường đã từng kết nối trước đó
  for (const host of knownDeviceHosts) {
    pushUnique(extractSubnetPrefix3(host));
  }

  // 2. Nếu máy tính đang ở 192.168.X.y (X >= 2, ví dụ Wi-Fi phụ 192.168.2.147), ưu tiên dải Modem cha 192.168.1 và 192.168.0
  for (const ip of localLanIps) {
    const pref = extractSubnetPrefix3(ip);
    if (pref.startsWith('192.168.')) {
      const thirdOctet = Number(pref.split('.')[2]);
      if (thirdOctet >= 2) {
        pushUnique('192.168.1');
        pushUnique('192.168.0');
      } else if (thirdOctet === 1) {
        pushUnique('192.168.0');
        pushUnique('192.168.2');
      } else if (thirdOctet === 0) {
        pushUnique('192.168.1');
        pushUnique('192.168.2');
      }
    } else if (pref.startsWith('10.')) {
      pushUnique('192.168.1');
      pushUnique('10.0.0');
    }
  }

  // 3. Bổ sung các dải trường học phổ biến còn lại
  for (const common of COMMON_SCHOOL_SUBNET_PREFIXES) {
    pushUnique(common);
  }

  return orderedCandidates.slice(0, Math.max(1, maxFallbackSubnets));
}

/**
 * Gộp danh sách thiết bị và nhãn dải mạng không trùng lặp từ nhiều lượt quét khác dải.
 *
 * @param {Array<{ scannedSubnets?: string[], discoveredDevices?: Object[] }>} scanPayloads - Kết quả từng chặng.
 * @returns {{ scannedSubnets: string[], discoveredDevices: Object[] }} Kết quả hợp nhất.
 */
export function mergeMultiSubnetScanPayloads(scanPayloads = []) {
  const subnetSet = new Set();
  const deviceMap = new Map();

  for (const payload of scanPayloads) {
    if (!payload) continue;
    for (const label of payload.scannedSubnets || []) {
      if (label) subnetSet.add(label);
    }
    for (const dev of payload.discoveredDevices || []) {
      if (!dev?.host) continue;
      const key = `${dev.host}:${dev.port || 80}`;
      if (!deviceMap.has(key)) {
        deviceMap.set(key, dev);
      }
    }
  }

  return {
    scannedSubnets: Array.from(subnetSet),
    discoveredDevices: Array.from(deviceMap.values())
  };
}
