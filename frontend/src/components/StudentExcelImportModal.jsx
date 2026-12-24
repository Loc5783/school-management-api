/**
 * Hộp thoại Nhập danh sách Học sinh từ Excel (.xlsx):
 * - Chuẩn hóa Mã ID Học sinh dạng số nguyên dương 8 chữ số `YY1YY2SSSS` (VD: `26270001` cho niên khóa `2026-2027`),
 *   tương thích 100% với máy chấm công Hikvision ISAPI, ZKTeco, Ronald Jack (`Int32`) và không bị Excel cắt số đầu.
 * - Xem trước chính xác Mã ID sẽ tự cấp, phát hiện trùng mã với học sinh cũ/nhân sự và hỗ trợ tự động cấp lại mã không trùng 1 chạm.
 * - Nút đóng `✕` nổi bật độ tương phản cao trên mọi kích thước màn hình + hỗ trợ phím `Esc` và đóng khi bấm nền ngoài.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import Icon from './Icon';
import EnrollmentStandardWarnings from './students/EnrollmentStandardWarnings';
import StudentPagination from './StudentPagination';
import { downloadExcelTemplate, previewExcelImport, confirmExcelImport } from '../api/students';
import { formatVietnamDate } from '../utils/dateHelpers';
import { getStoredUser } from '../utils/storage';

const MULTI_CLASS_TARGET = '__ALL__';

const computeCurrentSchoolYearInfo = (schoolYearStr = '') => {
  const now = new Date();
  const curStart = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const match = String(schoolYearStr || '').trim().match(/^(\d{4})\s*[-–/]\s*(\d{4})$/);
  const startYear = match ? Math.max(Number(match[1]), curStart) : curStart;
  const endYear = startYear + 1;
  const yy1 = String(startYear % 100).padStart(2, '0');
  const yy2 = String(endYear % 100).padStart(2, '0');
  const prefix = `${yy1}${yy2}`.startsWith('0') ? String(startYear) : `${yy1}${yy2}`;
  return {
    schoolYearLabel: `${startYear}–${endYear}`,
    prefix,
    exampleCode: `${prefix}0001`
  };
};

export default function StudentExcelImportModal({ isOpen, onClose, defaultClassroomId, classrooms = [], onSuccess }) {
  const navigate = useNavigate();
  const storedUser = getStoredUser() || {};
  const userRole = storedUser.role || '';
  const userPosition = String(storedUser.position || storedUser.employeeInfo?.position || '').trim().toLowerCase();
  const isSupervisorTeacher = userRole === 'teacher' && ['head_teacher', 'youth_leader', 'general_supervisor'].includes(userPosition);
  const isAdmin = userRole === 'admin';
  const canMultiClassImport = ['admin', 'principal', 'hr'].includes(userRole) || isSupervisorTeacher;

  const [prevDefaultClassroomId, setPrevDefaultClassroomId] = useState(defaultClassroomId);
  const [selectedClassId, setSelectedClassId] = useState(() => {
    if (defaultClassroomId) return defaultClassroomId;
    if (canMultiClassImport) return MULTI_CLASS_TARGET;
    return classrooms.length === 1 ? classrooms[0]._id : '';
  });

  if (prevDefaultClassroomId !== defaultClassroomId) {
    setPrevDefaultClassroomId(defaultClassroomId);
    if (defaultClassroomId) {
      setSelectedClassId(defaultClassroomId);
    } else if (canMultiClassImport) {
      setSelectedClassId(MULTI_CLASS_TARGET);
    } else if (classrooms.length === 1) {
      setSelectedClassId(classrooms[0]._id);
    }
  }

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [file, setFile] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [guardianConsentConfirmed, setGuardianConsentConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [successResult, setSuccessResult] = useState(null);
  const [importKey, setImportKey] = useState('');

  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setFile(null);
      setPreviewData(null);
      setSuccessResult(null);
      setImportKey('');
      setError('');
      setPreviewPage(1);
    }
  }

  const fileInputRef = useRef(null);
  const modalRef = useRef(null);
  const triggerRef = useRef(null);

  const onCloseRef = useRef(onClose);
  const confirmingRef = useRef(confirming);
  const previewingRef = useRef(previewing);

  useEffect(() => {
    onCloseRef.current = onClose;
    confirmingRef.current = confirming;
    previewingRef.current = previewing;
  });

  useEffect(() => {
    if (!isOpen) return;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    triggerRef.current = document.activeElement;

    const getFocusableElements = () => {
      if (!modalRef.current) return [];
      return Array.from(
        modalRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (!confirmingRef.current && !previewingRef.current) {
          onCloseRef.current?.();
        }
        return;
      }

      if (e.key === 'Tab') {
        const focusable = getFocusableElements();
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }

        const firstEl = focusable[0];
        const lastEl = focusable[focusable.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstEl || !modalRef.current?.contains(document.activeElement)) {
            e.preventDefault();
            lastEl.focus();
          }
        } else {
          if (document.activeElement === lastEl || !modalRef.current?.contains(document.activeElement)) {
            e.preventDefault();
            firstEl.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    const timer = setTimeout(() => {
      const focusable = getFocusableElements();
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        modalRef.current?.focus();
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus();
      }
    };
  }, [isOpen]);

  const currentClass = useMemo(
    () => classrooms.find((c) => String(c._id) === String(selectedClassId)),
    [classrooms, selectedClassId]
  );

  const yearCodeMeta = useMemo(
    () => computeCurrentSchoolYearInfo(currentClass?.schoolYear || classrooms[0]?.schoolYear || ''),
    [currentClass, classrooms]
  );

  const handleDownloadTemplate = async () => {
    if (downloading) return;
    try {
      setDownloading(true);
      setError('');
      const res = await downloadExcelTemplate();
      if (res.data?.type && (res.data.type.includes('json') || res.data.type.includes('html'))) {
        throw new Error('Máy chủ trả về phản hồi không đúng định dạng tệp Excel.');
      }
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Mau_Nhap_Hoc_Sinh_Kindexa.xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Không thể tải file mẫu. Vui lòng thử lại sau.');
    } finally {
      setDownloading(false);
    }
  };

  const handleFileChange = (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!selected.name.toLowerCase().endsWith('.xlsx')) {
      setError('Chỉ chấp nhận tập tin định dạng Excel (.xlsx). Nếu bạn đang dùng file .xls cũ, vui lòng lưu lại dưới dạng .xlsx.');
      setFile(null);
      setPreviewData(null);
      e.target.value = '';
      return;
    }

    if (selected.size === 0) {
      setError('Tập tin Excel đang rỗng (0 byte). Vui lòng kiểm tra và lưu dữ liệu trước khi tải lên.');
      setFile(null);
      setPreviewData(null);
      e.target.value = '';
      return;
    }

    if (selected.size > 5 * 1024 * 1024) {
      setError('Kích thước tập tin vượt quá 5 MB.');
      setFile(null);
      setPreviewData(null);
      e.target.value = '';
      return;
    }

    setFile(selected);
    setError('');
    setPreviewData(null);
    setSuccessResult(null);
    // Cho phép chọn lại chính file vừa sửa trên máy tính vẫn kích hoạt onChange
    e.target.value = '';
  };

  const handleUploadAndPreview = async () => {
    if (previewingRef.current) return;
    if (!selectedClassId) {
      setError('Vui lòng chọn chế độ nhập hoặc lớp học tiếp nhận dữ liệu trước khi tải lên.');
      return;
    }
    if (!file) {
      setError('Vui lòng chọn tập tin Excel (.xlsx) để tải lên.');
      return;
    }

    previewingRef.current = true;
    setPreviewing(true);
    setError('');
    setPreviewData(null);
    setPreviewPage(1);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('classroomId', selectedClassId);

      const res = await previewExcelImport(formData);
      setPreviewData(res.data.data);
      const stableKey = `import-${selectedClassId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setImportKey(stableKey);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể đọc và phân tích tập tin Excel.');
    } finally {
      previewingRef.current = false;
      setPreviewing(false);
    }
  };

  // Tự động xóa mã nhập tay bị trùng để hệ thống cấp Mã ID số nguyên niên khóa tiếp theo không trùng
  const handleAutoResolveCodeConflicts = () => {
    if (!previewData?.rows?.length) return;
    setPreviewData((prev) => {
      if (!prev) return prev;
      const updatedRows = prev.rows.map((r) => {
        if (!r.canAutoReassignCode) return r;
        return {
          ...r,
          studentCode: '',
          canAutoReassignCode: false,
          isValid: true,
          errors: []
        };
      });

      const validCount = updatedRows.filter((r) => r.isValid).length;
      const rowErrorCount = updatedRows.filter((r) => !r.isValid).length;
      const capacityBlocked = Boolean(prev.capacityExceeded);

      return {
        ...prev,
        rows: updatedRows,
        totalValid: validCount,
        totalErrors: rowErrorCount + (capacityBlocked ? 1 : 0),
        autoFixableCodeConflicts: 0,
        isValid: rowErrorCount === 0 && validCount > 0 && !capacityBlocked,
        canImport: rowErrorCount === 0 && validCount > 0 && !capacityBlocked
      };
    });
    setImportKey(`import-${selectedClassId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    setError('');
  };

  const handleConfirmImport = async () => {
    if (confirmingRef.current) return;
    if (!file || !previewData || !previewData.canImport || previewData.capacityExceeded) {
      setError(previewData?.capacityWarning || 'Dữ liệu chưa sẵn sàng hoặc còn lỗi. Vui lòng kiểm tra lại.');
      return;
    }

    if (!guardianConsentConfirmed) {
      setError(
        'Vui lòng tích xác nhận Nhà trường đã thu thập đồng thuận của Cha/Mẹ/Người giám hộ theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 & Nghị định 356/2025/NĐ-CP trước khi nhập danh sách học sinh.'
      );
      return;
    }

    confirmingRef.current = true;
    setConfirming(true);
    setError('');

    try {
      const activeKey = importKey || `import-${selectedClassId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (!importKey) {
        setImportKey(activeKey);
      }
      const payload = {
        classroomId: selectedClassId,
        parentalConsent: false,
        students: previewData.rows
      };

      const res = await confirmExcelImport(payload, activeKey);
      setSuccessResult(res.data);
      if (typeof onSuccess === 'function') {
        onSuccess(res.data.data, selectedClassId === MULTI_CLASS_TARGET ? '' : selectedClassId);
      }
    } catch (err) {
      if (err.response?.status && err.response.status >= 400 && err.response.status < 500) {
        setImportKey('');
      }
      setError(err.response?.data?.message || 'Không thể lưu học sinh vào hệ thống.');
    } finally {
      confirmingRef.current = false;
      setConfirming(false);
    }
  };

  const resetImport = () => {
    setFile(null);
    setPreviewData(null);
    setSuccessResult(null);
    setImportKey('');
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  if (!isOpen) return null;

  const isMultiMode = selectedClassId === MULTI_CLASS_TARGET;
  const previewRows = previewData?.rows || [];
  const pageSize = 10;
  const currentPreviewRows = previewRows.slice((previewPage - 1) * pageSize, previewPage * pageSize);

  return createPortal(
    <div
      className="modal-backdrop account-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !confirming && !previewing) {
          onClose?.();
        }
      }}
    >
      <div
        className="account-modal-card student-excel-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-excel-modal-title"
        ref={modalRef}
        tabIndex={-1}
      >
        <div className="account-modal-header">
          <div>
            <p className="card-kicker">NHẬP DỮ LIỆU HÀNG LOẠT &amp; ĐỒNG BỘ MÁY CHẤM CÔNG</p>
            <h2 id="import-excel-modal-title">Nhập danh sách học sinh từ Excel</h2>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            disabled={confirming || previewing}
            title="Đóng cửa sổ (Esc)"
            aria-label="Đóng cửa sổ"
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        <div className="excel-import-modal-body">
          {error && (
            <div className="timekeeping-notice error" role="alert" style={{ marginBottom: '14px' }}>
              <Icon name="alertCircle" size={17} />
              <span>{error}</span>
            </div>
          )}

          {successResult ? (
            <div className="excel-import-success-box">
              <div className="success-icon-wrap">
                <Icon name="check" size={32} />
              </div>
              <h3>{successResult.message}</h3>
              <p>
                Đã thêm thành công <strong>{successResult.data?.length || 0}</strong> học sinh{' '}
                {isMultiMode ? 'vào các lớp tương ứng theo file tổng.' : <>vào lớp <strong>{currentClass?.name || 'đã chọn'}</strong>.</>}
              </p>
              {successResult.parentSyncStats && (successResult.parentSyncStats.createdCount > 0 || successResult.parentSyncStats.linkedCount > 0) && (
                <div
                  className="timekeeping-notice success"
                  style={{
                    marginBottom: '14px',
                    textAlign: 'left',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    flexWrap: 'wrap'
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flex: '1 1 380px' }}>
                    <Icon name="check" size={16} />
                    <span>
                      <strong>Tài khoản Phụ huynh (ưu tiên Phụ huynh 1):</strong> Đã tự động tạo mới{' '}
                      <strong>{successResult.parentSyncStats.createdCount}</strong> tài khoản (Tên ĐN = SĐT hoặc Email, kèm{' '}
                      <strong>mật khẩu tạm ngẫu nhiên riêng từng TK tại Phiếu bàn giao</strong>)
                      {successResult.parentSyncStats.linkedCount > 0
                        ? ` và gộp thêm con vào ${successResult.parentSyncStats.linkedCount} tài khoản phụ huynh anh/chị/em đã có.`
                        : '.'}
                    </span>
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      className="button button-primary"
                      style={{ padding: '6px 12px', fontSize: '12.5px' }}
                      onClick={() => {
                        onClose?.();
                        navigate('/accounts?tab=handover');
                      }}
                    >
                      <Icon name="fileText" size={14} />
                      Xem &amp; In Phiếu bàn giao →
                    </button>
                  )}
                </div>
              )}
              <div className="success-students-list" style={{ width: '100%' }}>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>STT</th>
                        <th>Mã ID (Máy chấm công)</th>
                        <th>Mã định danh</th>
                        <th>Họ và tên</th>
                        <th>Lớp</th>
                        <th>Giới tính</th>
                        <th>Ngày sinh</th>
                      </tr>
                    </thead>
                    <tbody>
                      {successResult.data?.map((s, idx) => (
                        <tr key={s._id || idx}>
                          <td>{idx + 1}</td>
                          <td>
                            <span className="excel-id-code-pill">{s.studentCode}</span>
                          </td>
                          <td>{s.identityCode || '—'}</td>
                          <td><strong>{s.fullName}</strong></td>
                          <td>{s.currentClassName || s.className || '—'}</td>
                          <td>{s.gender === 'female' ? 'Nữ' : 'Nam'}</td>
                          <td>{formatVietnamDate(s.birthDate, '—')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="form-actions" style={{ marginTop: '20px' }}>
                <button type="button" className="button button-secondary" onClick={resetImport}>
                  Nhập thêm file khác
                </button>
                <button type="button" className="button button-primary" onClick={onClose}>
                  Đóng &amp; Xem danh sách học sinh
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Khung quy tắc Mã số Học sinh tự động tương thích Hikvision & mọi máy chấm công */}
              <div className="excel-id-rule-banner">
                <div>
                  <div className="excel-id-rule-formula">
                    <span>Quy tắc Mã số Học sinh tự động:</span>
                    <span className="excel-id-code-pill">{yearCodeMeta.prefix}</span>
                    <span>(Niên khóa {yearCodeMeta.schoolYearLabel}) +</span>
                    <span className="excel-id-code-pill">0001</span>
                    <span>(Số thứ tự) =</span>
                    <span className="excel-id-code-pill">{yearCodeMeta.exampleCode}</span>
                  </div>
                  <div style={{ marginTop: '5px', fontSize: '13px', color: '#334155', fontWeight: 600 }}>
                    Tương thích 100% máy chấm công <strong>Hikvision, ZKTeco, Ronald Jack...</strong> · Khuyến khích{' '}
                    <strong>để trống cột &ldquo;Mã ID học sinh&rdquo;</strong> để hệ thống tự cấp nối tiếp, không bao giờ trùng học sinh cũ.
                  </div>
                </div>
              </div>

              {/* Bước 1: Chọn chế độ nhập & tải mẫu */}
              <section className="excel-import-step-card">
                <div className="step-title-row">
                  <span className="step-badge">Bước 1</span>
                  <h4>Chọn phạm vi tiếp nhận và tải file Excel mẫu</h4>
                </div>
                <div className="import-setup-grid">
                  <label className="import-field">
                    <span>Phạm vi / Lớp học tiếp nhận (*)</span>
                    <select
                      value={selectedClassId}
                      onChange={(e) => {
                        setSelectedClassId(e.target.value);
                        setPreviewData(null);
                        setError('');
                      }}
                      disabled={previewing || confirming}
                      required
                    >
                      {canMultiClassImport && (
                        <option value={MULTI_CLASS_TARGET}>
                          Đẩy danh sách tổng toàn trường (Tự chia lớp theo cột &quot;Lớp&quot; trong Excel)
                        </option>
                      )}
                      {!canMultiClassImport && (
                        <option value="">-- Chọn lớp phụ trách tiếp nhận học sinh --</option>
                      )}
                      {classrooms.map((cls) => (
                        <option key={cls._id} value={cls._id}>
                          Đẩy riêng vào lớp: {cls.name} {cls.campus && cls.campus !== 'Cơ sở chính' ? `(${cls.campus})` : ''} — Hiện có {cls.statistics?.currentStudents || 0}/{cls.maxSize || 25} HS
                        </option>
                      ))}
                    </select>
                    <small className="field-hint">
                      {isMultiMode
                        ? 'Dành cho Ban Giám hiệu / Nhân sự đẩy 1 file tổng cho nhiều lớp cùng lúc.'
                        : 'Dành cho Giáo viên chủ nhiệm hoặc khi đẩy danh sách của riêng 1 lớp.'}
                    </small>
                    {!classrooms.length && (
                      <small className="field-hint text-danger">
                        Hiện chưa có lớp học nào đang hoạt động để tiếp nhận học sinh.
                      </small>
                    )}
                  </label>

                  <div className="import-field download-action">
                    <span>Mẫu Excel chuẩn (2 Phụ huynh &amp; Chuẩn Mã ID {yearCodeMeta.exampleCode})</span>
                    <button
                      type="button"
                      className="button button-secondary download-template-btn"
                      onClick={handleDownloadTemplate}
                      disabled={downloading}
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      <Icon name="download" size={16} />
                      {downloading ? 'Đang tải mẫu...' : 'Tải file Excel mẫu (.xlsx)'}
                    </button>
                    <small className="field-hint">
                      Đã điền sẵn <strong>1 dòng bé mẫu minh họa ở dòng 2</strong>, dropdown Lớp, cột Mã ID máy chấm công (để trống tự sinh {yearCodeMeta.exampleCode}) và cột Mã định danh cá nhân 12 số riêng biệt.
                    </small>
                  </div>
                </div>
              </section>

              {/* Bước 2: Chọn file và xem trước */}
              <section className="excel-import-step-card" style={{ marginBottom: previewData ? '16px' : '0' }}>
                <div className="step-title-row">
                  <span className="step-badge">Bước 2</span>
                  <h4>Chọn file Excel đã điền và kiểm tra dữ liệu</h4>
                </div>
                <div className="step-upload-row" style={{ justifyContent: 'space-between' }}>
                  <div className="step-upload-row">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      onChange={handleFileChange}
                      style={{ display: 'none' }}
                      id="excel-file-upload-input"
                      disabled={previewing || confirming}
                    />
                    <label htmlFor="excel-file-upload-input" className="button button-secondary upload-btn">
                      <Icon name="upload" size={16} />
                      {file ? 'Chọn file khác' : 'Chọn file Excel (.xlsx)'}
                    </label>
                    {file && (
                      <span className="selected-file-info">
                        <strong>{file.name}</strong> ({(file.size / 1024).toFixed(1)} KB)
                      </span>
                    )}
                    <button
                      type="button"
                      className="button button-primary check-file-btn"
                      onClick={handleUploadAndPreview}
                      disabled={!file || !selectedClassId || !classrooms.length || previewing || confirming}
                    >
                      {previewing ? 'Đang kiểm tra...' : 'Kiểm tra & Xem trước'}
                    </button>
                  </div>

                  {!previewData && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={onClose}
                      disabled={previewing || confirming}
                    >
                      Đóng
                    </button>
                  )}
                </div>
              </section>

              {/* Bước 3: Bảng xem trước dữ liệu, Mã ID dự kiến và đối chiếu trùng lặp */}
              {previewData && (
                <section className="excel-import-preview-section">
                  <div className="preview-summary-bar">
                    <div className="summary-tags" style={{ alignItems: 'center' }}>
                      <span className="summary-item total">
                        Tổng số: <strong>{previewData.totalRows}</strong> dòng
                      </span>
                      <span className="summary-item valid">
                        Hợp lệ: <strong>{previewData.totalValid}</strong>
                      </span>
                      {previewData.classSummary?.length > 0 && (
                        <span className="summary-item total">
                          Phân bổ: <strong>{previewData.classSummary.map((c) => `${c.className} (+${c.addingCount})`).join(', ')}</strong>
                        </span>
                      )}
                      {previewData.totalErrors > 0 && (
                        <span className="summary-item error">
                          Lỗi: <strong>{previewData.totalErrors}</strong>
                        </span>
                      )}

                      {previewData.autoFixableCodeConflicts > 0 && (
                        <button
                          type="button"
                          className="button button-primary"
                          style={{ minHeight: '36px', padding: '0 14px', fontSize: '13px' }}
                          onClick={handleAutoResolveCodeConflicts}
                        >
                          Tự động cấp lại Mã ID chuẩn không trùng ({previewData.autoFixableCodeConflicts} dòng)
                        </button>
                      )}
                    </div>

                    {previewData.capacityWarning && (
                      <div className={`preview-capacity-alert ${previewData.capacityExceeded ? 'capacity-exceeded' : ''}`}>
                        <Icon name="alertCircle" size={16} />
                        <span>{previewData.capacityWarning} {previewData.capacityExceeded ? '(Không thể nhập khi vượt quá sĩ số)' : ''}</span>
                      </div>
                    )}
                    {((previewData.ageOrTextureMismatchCount || 0) > 0 ||
                      (previewData.classroomStandardWarnings?.length || 0) > 0) && (
                      <EnrollmentStandardWarnings
                        warnings={[
                          ...(previewData.ageOrTextureMismatchCount > 0
                            ? [
                                {
                                  code: 'BATCH_AGE_MISMATCH',
                                  message: `Có ${previewData.ageOrTextureMismatchCount} dòng học sinh có độ tuổi lệch quá ±6 tháng so với khối lớp hoặc trẻ < 18 tháng để "Cơm thường" (xem chi tiết từng dòng bên dưới — không tự động chuyển lớp).`
                                }
                              ]
                            : []),
                          ...(previewData.classroomStandardWarnings || [])
                        ]}
                      />
                    )}
                  </div>

                  <div className="preview-table-wrap">
                    <table className="data-table preview-table">
                      <thead>
                        <tr>
                          <th>Dòng</th>
                          <th>Lớp</th>
                          <th>Mã ID (Máy chấm công)</th>
                          <th>Họ và tên</th>
                          <th>Ngày sinh</th>
                          <th>Giới tính</th>
                          <th>Phụ huynh 1 &amp; 2</th>
                          <th>Trạng thái kiểm tra</th>
                        </tr>
                      </thead>
                      <tbody>
                        {currentPreviewRows.map((row) => (
                          <tr key={row.rowNumber} className={row.isValid ? 'row-valid' : 'row-invalid'}>
                            <td><strong>{row.rowNumber}</strong></td>
                            <td><strong>{row.resolvedClassName || row.classNameInput || '—'}</strong></td>
                            <td>
                              {row.studentCode ? (
                                <div>
                                  <strong>{row.studentCode}</strong>
                                  {row.canAutoReassignCode && row.suggestedStudentCode && (
                                    <div className="excel-auto-id-tag">
                                      Gợi ý mã trống: {row.suggestedStudentCode}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div>
                                  <strong>{row.suggestedStudentCode || previewData.codeFormatExample || yearCodeMeta.exampleCode}</strong>
                                  <div>
                                    <span className="excel-auto-id-tag">Tự cấp không trùng</span>
                                  </div>
                                </div>
                              )}
                              {row.identityCode && (
                                <small style={{ display: 'block', marginTop: '3px', color: '#475569' }}>
                                  ĐD: {row.identityCode}
                                </small>
                              )}
                            </td>
                            <td><strong>{row.fullName || '—'}</strong></td>
                            <td>{row.birthDateFormatted || '—'}</td>
                            <td>{row.genderText || '—'}</td>
                            <td>
                              {row.parent1Name ? (
                                <div>
                                  <b>PH1 (TK chính):</b> {row.parent1Name}{' '}
                                  {row.parent1Phone || row.parent1Email ? `(${row.parent1Phone || row.parent1Email})` : ''}
                                </div>
                              ) : '—'}
                              {row.parent2Name && (
                                <small style={{ display: 'block', color: '#475569' }}>
                                  <b>PH2:</b> {row.parent2Name}{' '}
                                  {row.parent2Phone || row.parent2Email ? `(${row.parent2Phone || row.parent2Email})` : ''}
                                </small>
                              )}
                            </td>
                            <td>
                              {row.isValid ? (
                                <span className="badge badge-success">
                                  <Icon name="check" size={14} /> Hợp lệ
                                </span>
                              ) : (
                                <div className="row-error-list">
                                  {(row.errors || []).map((err, errIdx) => (
                                    <span key={errIdx} className="badge badge-danger">
                                      {err}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <StudentPagination
                    total={previewRows.length}
                    page={previewPage}
                    pageSize={pageSize}
                    onChange={setPreviewPage}
                  />

                  <div className="preview-confirm-footer">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: '1 1 420px' }}>
                      <div className="policy-notice">
                        <Icon name="shield" size={16} />
                        <span>
                          Mã ID tự động cấp trong giao dịch nguyên khối, đảm bảo không bao giờ trùng học sinh cũ và nạp thẳng được lên máy chấm công Hikvision / ZKTeco.
                        </span>
                      </div>
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '8px',
                          padding: '9px 12px',
                          borderRadius: '10px',
                          background: '#EFFBD9',
                          border: '1px solid #C5E4B3',
                          fontSize: '12.5px',
                          lineHeight: 1.5,
                          color: '#1E293B',
                          cursor: 'pointer'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={guardianConsentConfirmed}
                          onChange={(e) => {
                            setGuardianConsentConfirmed(e.target.checked);
                            if (e.target.checked && error) setError('');
                          }}
                          style={{ marginTop: '3px', accentColor: '#237B3D' }}
                        />
                        <span>
                          <strong>Xác nhận Luật 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP:</strong> Nhà trường cam kết nhập danh sách đúng mục đích quản lý giáo dục mầm non. Các hồ sơ nhập từ Excel mặc định mang trạng thái <strong>&quot;Chưa thu bằng chứng đồng thuận&quot;</strong> (không tự gán tên người nhập file làm người đồng ý); nhà trường hoặc phụ huynh sẽ ghi nhận từng phiếu đồng thuận của Cha/Mẹ trên hồ sơ trẻ.
                        </span>
                      </label>
                    </div>
                    <div className="footer-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={onClose}
                        disabled={confirming}
                      >
                        Đóng
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={resetImport}
                        disabled={confirming}
                      >
                        Chọn file khác
                      </button>
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={handleConfirmImport}
                        disabled={!previewData.canImport || previewData.capacityExceeded || confirming || !guardianConsentConfirmed}
                      >
                        {confirming ? 'Đang lưu vào hệ thống...' : `Xác nhận nhập ${previewData.totalValid} học sinh`}
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
