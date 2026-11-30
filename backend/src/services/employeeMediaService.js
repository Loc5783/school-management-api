'use strict';

/**
 * @fileoverview Dịch vụ Quản lý Hồ sơ Đa phương tiện Nhân sự (`employeeMediaService`).
 *
 * Đảm nhận:
 * 1. Tải lên và xác thực chữ ký nhị phân (Magic Bytes) cho Ảnh chân dung, Ảnh CCCD,
 *    Bằng cấp/Chứng chỉ, Giấy khám sức khỏe, Hợp đồng PDF và Video/Audio tiết dạy mẫu.
 * 2. Lưu trữ cô lập theo từng cơ sở trường học (`uploads/hr-media/<tenantKey>/`) kèm chống Path Traversal.
 * 3. Phục vụ đọc/phát luồng đa phương tiện có kiểm tra quyền & `tenantId` (hỗ trợ HTTP Range 206 cho Video/Audio).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const Employee = require('../models/zone2_hr/Employee');
const User = require('../models/zone1_system/User');
const AuditLog = require('../models/zone1_system/AuditLog');
const { buildTenantFilter } = require('./tenantFilterService');
const {
  HR_MEDIA_CATEGORY_LABELS,
  normalizeHrMediaCategory
} = require('../constants/preschoolEnums');

const MAX_MEDIA_FILE_BYTES = 15 * 1024 * 1024; // 15 MB mỗi tệp đa phương tiện
const MAX_ATTACHMENTS_PER_EMPLOYEE = 24;
const UPLOAD_ROOT = path.resolve(__dirname, '../../uploads/hr-media');

if (!fs.existsSync(UPLOAD_ROOT)) {
  fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
}

const httpError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MEDIA_FILE_BYTES, files: 1 }
});

/**
 * Middleware nhận tệp `mediaFile` từ `multipart/form-data` (bỏ qua nếu client gửi JSON đính kèm link).
 */
const uploadEmployeeMediaMiddleware = (req, res, next) => {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    return next();
  }
  memoryUpload.single('mediaFile')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        message: 'Dung lượng tệp đa phương tiện không được vượt quá 15MB.'
      });
    }
    return res.status(400).json({
      success: false,
      message: err.message || 'Không thể tiếp nhận tệp tải lên.'
    });
  });
};

/**
 * Kiểm tra chữ ký nhị phân (Magic Bytes) thực tế của tệp tải lên để chống giả mạo phần mở rộng.
 *
 * @param {Buffer} buffer
 * @returns {{ mediaType: 'image'|'pdf'|'video'|'audio', mimeType: string, ext: string } | null}
 */
const detectMediaSignature = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // 1. PDF (%PDF-)
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return { mediaType: 'pdf', mimeType: 'application/pdf', ext: '.pdf' };
  }

  // 2. PNG (89 50 4E 47 0D 0A 1A 0A)
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mediaType: 'image', mimeType: 'image/png', ext: '.png' };
  }

  // 3. JPEG (FF D8 FF)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mediaType: 'image', mimeType: 'image/jpeg', ext: '.jpg' };
  }

  // 4. GIF (GIF87a / GIF89a)
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return { mediaType: 'image', mimeType: 'image/gif', ext: '.gif' };
  }

  // 5. RIFF container: WEBP hoặc WAV
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46
  ) {
    if (
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return { mediaType: 'image', mimeType: 'image/webp', ext: '.webp' };
    }
    if (
      buffer[8] === 0x57 &&
      buffer[9] === 0x41 &&
      buffer[10] === 0x56 &&
      buffer[11] === 0x45
    ) {
      return { mediaType: 'audio', mimeType: 'audio/wav', ext: '.wav' };
    }
  }

  // 6. MP4 / MOV ISO Base Media (bytes 4..7 == 'ftyp')
  if (
    buffer[4] === 0x66 &&
    buffer[5] === 0x74 &&
    buffer[6] === 0x79 &&
    buffer[7] === 0x70
  ) {
    return { mediaType: 'video', mimeType: 'video/mp4', ext: '.mp4' };
  }

  // 7. WebM / Matroska (1A 45 DF A3)
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { mediaType: 'video', mimeType: 'video/webm', ext: '.webm' };
  }

  // 8. OGG Audio (OggS)
  if (
    buffer[0] === 0x4f &&
    buffer[1] === 0x67 &&
    buffer[2] === 0x67 &&
    buffer[3] === 0x53
  ) {
    return { mediaType: 'audio', mimeType: 'audio/ogg', ext: '.ogg' };
  }

  // 9. MP3 (ID3 tag hoặc MPEG frame sync)
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) ||
    (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
  ) {
    return { mediaType: 'audio', mimeType: 'audio/mpeg', ext: '.mp3' };
  }

  return null;
};

/**
 * Suy luận loại đa phương tiện cho đường dẫn ngoài (`https://...`).
 *
 * @param {string} rawUrl
 * @param {string} requestedType
 * @returns {{ mediaType: 'image'|'pdf'|'video'|'audio', mimeType: string }}
 */
const inferExternalMediaType = (rawUrl, requestedType = '') => {
  const cleanType = String(requestedType || '').trim().toLowerCase();
  if (['image', 'pdf', 'video', 'audio'].includes(cleanType)) {
    const defaultMime = {
      image: 'image/jpeg',
      pdf: 'application/pdf',
      video: 'video/mp4',
      audio: 'audio/mpeg'
    }[cleanType];
    return { mediaType: cleanType, mimeType: defaultMime };
  }
  const lower = String(rawUrl || '').split('?')[0].toLowerCase();
  if (lower.endsWith('.pdf')) return { mediaType: 'pdf', mimeType: 'application/pdf' };
  if (/\.(mp4|webm|mov)$/i.test(lower) || /youtube\.com|youtu\.be|vimeo\.com/i.test(lower)) {
    return { mediaType: 'video', mimeType: 'video/mp4' };
  }
  if (/\.(mp3|wav|ogg|m4a)$/i.test(lower)) {
    return { mediaType: 'audio', mimeType: 'audio/mpeg' };
  }
  return { mediaType: 'image', mimeType: 'image/jpeg' };
};

const isContainedInDir = (parentDir, childPath) => {
  const resolvedParent = path.resolve(parentDir);
  const resolvedChild = path.resolve(childPath);
  const isWin = process.platform === 'win32';
  const pNorm = isWin ? resolvedParent.toLowerCase() : resolvedParent;
  const cNorm = isWin ? resolvedChild.toLowerCase() : resolvedChild;
  const rel = path.relative(pNorm, cNorm);
  return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
};

const getTenantFolderKey = (tenantId) => {
  const str = String(tenantId || '').trim();
  return /^[a-fA-F0-9]{24}$/.test(str) ? str.toLowerCase() : 'legacy';
};

/**
 * Giải quyết đường dẫn tệp vật lý an toàn trong thư mục riêng của từng trường (`tenantId`).
 */
const resolveSafeMediaPath = (tenantId, filename) => {
  if (!filename || typeof filename !== 'string') return null;
  const trimmed = filename.trim();
  if (
    !trimmed ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0')
  ) {
    return null;
  }
  const safeName = path.basename(trimmed);
  if (safeName !== trimmed) return null;

  const tenantDir = path.resolve(UPLOAD_ROOT, getTenantFolderKey(tenantId));
  if (!isContainedInDir(UPLOAD_ROOT, tenantDir)) return null;
  if (!fs.existsSync(tenantDir)) {
    fs.mkdirSync(tenantDir, { recursive: true });
  }

  const candidate = path.resolve(tenantDir, safeName);
  if (!isContainedInDir(tenantDir, candidate)) return null;

  if (fs.existsSync(candidate)) {
    try {
      const lstat = fs.lstatSync(candidate);
      if (lstat.isSymbolicLink()) return null;
      const realDir = fs.realpathSync(tenantDir);
      const realFile = fs.realpathSync(candidate);
      if (!isContainedInDir(realDir, realFile)) return null;
      return realFile;
    } catch {
      return null;
    }
  }
  return candidate;
};

/**
 * Thêm tệp đa phương tiện (upload trực tiếp hoặc gắn link ngoài) vào hồ sơ nhân sự.
 *
 * @param {import('express').Request} req
 * @returns {Promise<{ employee: object, mediaItem: object }>}
 */
const addMediaToEmployee = async (req) => {
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
  const employeeId = req.params.id;
  if (!mongoose.isValidObjectId(employeeId)) {
    throw httpError('ID nhân sự không hợp lệ', 400);
  }

  const employee = await Employee.findOne({ _id: employeeId, ...tenantFilter });
  if (!employee) {
    throw httpError('Không tìm thấy hồ sơ nhân sự trong phạm vi trường này', 404);
  }

  if ((employee.mediaAttachments?.length || 0) >= MAX_ATTACHMENTS_PER_EMPLOYEE) {
    throw httpError(
      `Mỗi hồ sơ nhân sự tối đa đính kèm ${MAX_ATTACHMENTS_PER_EMPLOYEE} tệp minh chứng. Vui lòng xóa bớt tệp cũ trước khi thêm mới.`,
      422
    );
  }

  const category = normalizeHrMediaCategory(req.body?.category);
  const defaultTitle = HR_MEDIA_CATEGORY_LABELS[category] || 'Tệp đính kèm nhân sự';
  const rawTitle = String(req.body?.title || req.file?.originalname || defaultTitle).trim().slice(0, 160);
  const setAsAvatar =
    category === 'AVATAR' ||
    req.body?.setAsAvatar === true ||
    req.body?.setAsAvatar === 'true';

  const mediaId = new mongoose.Types.ObjectId();
  let newAttachment = null;
  let writtenFilePath = null;

  try {
    if (req.file && req.file.buffer) {
      const detected = detectMediaSignature(req.file.buffer);
      if (!detected) {
        throw httpError(
          'Định dạng tệp không hợp lệ hoặc bị hỏng. Hệ thống hỗ trợ Ảnh (JPG, PNG, WebP, GIF), Tài liệu PDF, Video (MP4, WebM) và Âm thanh (MP3, WAV, OGG).',
          422
        );
      }
      if (category === 'AVATAR' && detected.mediaType !== 'image') {
        throw httpError('Ảnh thẻ chân dung bắt buộc phải là tệp hình ảnh (JPG, PNG, WebP, GIF).', 422);
      }

      const generatedFilename = `${employee._id}_${crypto.randomUUID()}${detected.ext}`;
      const targetPath = resolveSafeMediaPath(employee.tenantId, generatedFilename);
      if (!targetPath) {
        throw httpError('Không thể khởi tạo đường dẫn lưu trữ an toàn cho tệp đính kèm', 500);
      }
      fs.writeFileSync(targetPath, req.file.buffer);
      writtenFilePath = targetPath;

      newAttachment = {
        _id: mediaId,
        category,
        title: rawTitle || defaultTitle,
        mediaType: detected.mediaType,
        mimeType: detected.mimeType,
        filename: generatedFilename,
        externalUrl: '',
        sizeBytes: req.file.buffer.length,
        uploadedAt: new Date(),
        uploadedBy: req.user?._id || null
      };
    } else if (req.body?.externalUrl) {
      const cleanUrl = String(req.body.externalUrl).trim();
      if (!/^https?:\/\/[^\s]+$/i.test(cleanUrl) || cleanUrl.length > 1000) {
        throw httpError('Đường dẫn đa phương tiện phải bắt đầu bằng http:// hoặc https:// hợp lệ', 422);
      }
      const inferred = inferExternalMediaType(cleanUrl, req.body?.mediaType);
      if (category === 'AVATAR' && inferred.mediaType !== 'image') {
        throw httpError('Ảnh thẻ chân dung phải là đường dẫn hình ảnh hợp lệ', 422);
      }
      newAttachment = {
        _id: mediaId,
        category,
        title: rawTitle || defaultTitle,
        mediaType: inferred.mediaType,
        mimeType: inferred.mimeType,
        filename: '',
        externalUrl: cleanUrl,
        sizeBytes: 0,
        uploadedAt: new Date(),
        uploadedBy: req.user?._id || null
      };
    } else {
      throw httpError('Vui lòng chọn tệp tải lên từ thiết bị hoặc nhập đường dẫn đa phương tiện hợp lệ', 400);
    }

    employee.mediaAttachments.push(newAttachment);

    if (setAsAvatar && newAttachment.mediaType === 'image') {
      const nextAvatarUrl =
        newAttachment.externalUrl ||
        `/api/hr/employees/${employee._id}/media/${mediaId}/file`;
      employee.avatarUrl = nextAvatarUrl;
      if (employee.userId) {
        await User.updateOne(
          { _id: employee.userId, ...tenantFilter },
          { $set: { 'profile.avatar': nextAvatarUrl } }
        );
      }
    }

    await employee.save();

    await AuditLog.create([
      {
        ...(employee.tenantId ? { tenantId: employee.tenantId } : {}),
        actorId: req.user._id,
        actorUsername: req.user.username,
        action: 'EMPLOYEE_UPDATED',
        targetType: 'Employee',
        targetId: employee._id,
        reason: `Đính kèm hồ sơ đa phương tiện: ${newAttachment.title}`,
        after: {
          mediaAdded: `${HR_MEDIA_CATEGORY_LABELS[category] || category} (${newAttachment.mediaType.toUpperCase()})`
        }
      }
    ]);

    const savedItem = employee.mediaAttachments.id(mediaId) || newAttachment;
    return { employee, mediaItem: savedItem };
  } catch (err) {
    if (writtenFilePath && fs.existsSync(writtenFilePath)) {
      try {
        fs.unlinkSync(writtenFilePath);
      } catch {
        // Bỏ qua lỗi dọn dẹp tệp tạm
      }
    }
    throw err;
  }
};

/**
 * Đọc hoặc phát trực tiếp (HTTP Range 206 cho Video/Audio) tệp đa phương tiện nhân sự trong phạm vi `tenantId`.
 */
const streamEmployeeMediaFile = async (req, res) => {
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
  const { id: employeeId, mediaId } = req.params;
  if (!mongoose.isValidObjectId(employeeId) || !mongoose.isValidObjectId(mediaId)) {
    throw httpError('Định danh tệp đa phương tiện không hợp lệ', 400);
  }

  const employee = await Employee.findOne({ _id: employeeId, ...tenantFilter })
    .select('tenantId userId mediaAttachments')
    .lean();
  if (!employee) {
    throw httpError('Không tìm thấy hồ sơ nhân sự', 404);
  }

  // Cho phép nhân sự tự xem ảnh/hồ sơ của chính mình hoặc Admin/Principal/HR/Accountant trong cùng trường
  const viewerRole = req.user?.role || '';
  const isHrViewer = ['admin', 'principal', 'hr', 'accountant'].includes(viewerRole);
  const isSelfOwner = employee.userId && String(employee.userId) === String(req.user?._id || '');
  if (!isHrViewer && !isSelfOwner) {
    throw httpError('Bạn không có quyền truy cập tệp hồ sơ nhân sự này', 403);
  }

  const item = (employee.mediaAttachments || []).find((m) => String(m._id) === String(mediaId));
  if (!item) {
    throw httpError('Không tìm thấy tệp đính kèm trong hồ sơ nhân sự', 404);
  }

  if (item.externalUrl && !item.filename) {
    return res.redirect(302, item.externalUrl);
  }

  const filePath = resolveSafeMediaPath(employee.tenantId, item.filename);
  if (!filePath || !fs.existsSync(filePath)) {
    throw httpError('Tệp vật lý không còn tồn tại trên máy chủ lưu trữ', 404);
  }

  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size === 0) {
    throw httpError('Tệp đính kèm không hợp lệ', 404);
  }

  const totalSize = stat.size;
  const contentType = item.mimeType || 'application/octet-stream';
  const safeDownloadName = encodeURIComponent(item.title || item.filename || 'ho-so-nhan-su');

  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${safeDownloadName}`);

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
    const [startStr, endStr] = rangeHeader.replace(/bytes=/, '').split('-');
    const start = startStr ? parseInt(startStr, 10) : 0;
    const end = endStr ? Math.min(parseInt(endStr, 10), totalSize - 1) : totalSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', end - start + 1);
    return fs.createReadStream(filePath, { start, end }).pipe(res);
  }

  res.setHeader('Content-Length', totalSize);
  return fs.createReadStream(filePath).pipe(res);
};

/**
 * Xóa một tệp đính kèm đa phương tiện khỏi hồ sơ nhân sự và dọn tệp vật lý an toàn.
 *
 * @param {import('express').Request} req
 * @returns {Promise<object>}
 */
const removeEmployeeMedia = async (req) => {
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
  const { id: employeeId, mediaId } = req.params;
  if (!mongoose.isValidObjectId(employeeId) || !mongoose.isValidObjectId(mediaId)) {
    throw httpError('Định danh tệp cần xóa không hợp lệ', 400);
  }

  const employee = await Employee.findOne({ _id: employeeId, ...tenantFilter });
  if (!employee) {
    throw httpError('Không tìm thấy hồ sơ nhân sự', 404);
  }

  const target = employee.mediaAttachments.id(mediaId);
  if (!target) {
    throw httpError('Tệp đính kèm không tồn tại hoặc đã bị xóa trước đó', 404);
  }

  const removedTitle = target.title || target.filename || 'Tệp đính kèm';
  const removedFilename = target.filename;
  const mediaApiPath = `/api/hr/employees/${employee._id}/media/${mediaId}/file`;

  target.deleteOne();

  if (
    employee.avatarUrl &&
    (employee.avatarUrl.includes(String(mediaId)) || employee.avatarUrl === mediaApiPath)
  ) {
    const fallbackAvatar = (employee.mediaAttachments || []).find(
      (m) => String(m._id) !== String(mediaId) && m.category === 'AVATAR' && m.mediaType === 'image'
    );
    const nextAvatar = fallbackAvatar
      ? (fallbackAvatar.externalUrl || `/api/hr/employees/${employee._id}/media/${fallbackAvatar._id}/file`)
      : '';
    employee.avatarUrl = nextAvatar;
    if (employee.userId) {
      await User.updateOne(
        { _id: employee.userId, ...tenantFilter },
        { $set: { 'profile.avatar': nextAvatar } }
      );
    }
  }

  await employee.save();

  if (removedFilename) {
    const filePath = resolveSafeMediaPath(employee.tenantId, removedFilename);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Không chặn phản hồi nếu ổ đĩa đang bận
      }
    }
  }

  await AuditLog.create([
    {
      ...(employee.tenantId ? { tenantId: employee.tenantId } : {}),
      actorId: req.user._id,
      actorUsername: req.user.username,
      action: 'EMPLOYEE_UPDATED',
      targetType: 'Employee',
      targetId: employee._id,
      reason: `Xóa tệp đa phương tiện: ${removedTitle}`,
      before: { mediaRemoved: removedTitle }
    }
  ]);

  return employee;
};

module.exports = {
  uploadEmployeeMediaMiddleware,
  addMediaToEmployee,
  streamEmployeeMediaFile,
  removeEmployeeMedia
};

