import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import DatePickerInput from './ui/DatePickerInput';
import {
  getSuperAdminAuditLogs,
  getSuperAdminSchoolLogs,
  searchSuperAdminSchoolsLookup
} from '../api/multiSchool';
import { LOG_TYPE_TITLES } from './multi-school/superAdminAuditConstants';
import SuperAdminAuditTable from './multi-school/SuperAdminAuditTable';

/**
 * Bảng Nhật ký Giám sát Đa tầng dành cho Quản trị Tổng (SuperAdmin),
 * hiển thị đầy đủ Người thực hiện, Hành động, Thời gian chính xác & Địa chỉ IP.
 */
export default function SuperAdminAuditPanel({
  schools = [],
  totalSchoolsCount = 0,
  initialSchoolId = 'all',
  initialLogType = 'school_audit'
}) {
  const [logType, setLogType] = useState(initialLogType || 'school_audit');
  const [selectedSchoolId, setSelectedSchoolId] = useState(initialSchoolId || 'all');
  const [schoolLookupQuery, setSchoolLookupQuery] = useState('');
  const [lookupSchools, setLookupSchools] = useState([]);
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(true);

  const loadLogs = useCallback(async (targetPage = 1) => {
    setLoadingLogs(true);
    try {
      const commonParams = {
        page: targetPage,
        limit: 25,
        action: actionFilter || undefined,
        search: search.trim() || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined
      };
      const res = logType === 'platform'
        ? await getSuperAdminAuditLogs(commonParams)
        : await getSuperAdminSchoolLogs({
            ...commonParams,
            logType,
            schoolId: selectedSchoolId !== 'all' ? selectedSchoolId : undefined
          });
      setLogs(res.data?.data || []);
      setPagination(res.data?.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
    } catch {
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, [logType, selectedSchoolId, actionFilter, search, fromDate, toDate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs(1);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadLogs]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchSuperAdminSchoolsLookup({ q: schoolLookupQuery.trim(), limit: 40 })
        .then((res) => {
          if (!cancelled) setLookupSchools(res.data?.data || []);
        })
        .catch(() => {});
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [schoolLookupQuery]);

  const selectableSchools = useMemo(() => {
    const base = lookupSchools.length > 0 ? lookupSchools : schools;
    if (selectedSchoolId === 'all') return base;
    if (base.some((s) => String(s._id) === String(selectedSchoolId))) return base;
    const pinned = schools.find((s) => String(s._id) === String(selectedSchoolId));
    return pinned ? [pinned, ...base] : base;
  }, [lookupSchools, schools, selectedSchoolId]);

  return (
    <div>
      <section className="content-card student-list-card" style={{ marginBottom: 20 }}>
        <div className="list-toolbar">
          <div>
            <p className="card-kicker">TRUNG TÂM GIÁM SÁT NHẬT KÝ ĐA TẦNG (NHẬT KÝ TRƯỜNG &amp; HỆ THỐNG)</p>
            <h2>{LOG_TYPE_TITLES[logType] || 'Nhật ký hoạt động'} ({pagination.total} bản ghi)</h2>
            <p>
              Lưu vết bất biến ai đã thực hiện thao tác gì, vào thời điểm nào và từ địa chỉ IP nào (kể cả lịch sử dọn dữ liệu, xóa trắng hoặc xóa vĩnh viễn trường).
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="button button-secondary" onClick={() => loadLogs(pagination.page)} disabled={loadingLogs}>
              <Icon name="refresh" size={15} /> Làm mới
            </button>
          </div>
        </div>

        <div className="superadmin-report-tabs" style={{ padding: '0 22px 14px', margin: '0 0 14px' }}>
          {[
            ['school_audit', 'Nhật ký Nghiệp vụ từng trường'],
            ['webhook', 'Nhật ký Webhook Máy chấm công'],
            ['attendance_audit', 'Nhật ký Tính công & Ca làm'],
            ['platform', 'Nhật ký Cấp Hệ thống (SuperAdmin)']
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`superadmin-report-tab ${logType === key ? 'active' : ''}`}
              onClick={() => { setLogType(key); setActionFilter(''); }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="student-filters" style={{ padding: '0 22px 16px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {logType !== 'platform' && (
            <>
              <input
                value={schoolLookupQuery}
                onChange={(e) => setSchoolLookupQuery(e.target.value)}
                placeholder="Lọc nhanh mã/tên trường..."
                style={{ padding: '10px 13px', borderRadius: 10, border: '1px solid #DFD3B6', background: '#FFFDF7', minWidth: 210 }}
              />
              <select
                value={selectedSchoolId}
                onChange={(e) => setSelectedSchoolId(e.target.value)}
                style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid #9AE058', background: '#F2FCE2', color: '#165B2B', fontWeight: 700, minWidth: 240 }}
              >
                <option value="all">
                  Tất cả các trường trên nền tảng ({totalSchoolsCount || selectableSchools.length} trường)
                </option>
                {selectableSchools.map((s) => (
                  <option key={s._id} value={s._id}>
                    [{s.code}] {s.displayName || s.name}{s.address && !s.hasDuplicateName ? ` — ${s.address}` : ''}
                  </option>
                ))}
              </select>
            </>
          )}

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
            <span>Từ ngày</span>
            <DatePickerInput aria-label="Từ ngày" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} />
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
            <span>Đến ngày</span>
            <DatePickerInput aria-label="Đến ngày" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} />
          </label>

          {(fromDate || toDate) && (
            <button type="button" className="button button-secondary" style={{ padding: '7px 11px', fontSize: 12 }} onClick={() => { setFromDate(''); setToDate(''); }}>
              Xóa lọc ngày
            </button>
          )}

          <label className="search-box" style={{ flex: '1 1 240px' }}>
            <Icon name="search" size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                logType === 'webhook'
                  ? 'Tìm theo mã học sinh, mã nhân viên, tên thiết bị...'
                  : logType === 'platform'
                    ? 'Tìm theo người làm, địa chỉ IP, mã trường, lý do...'
                    : 'Tìm theo người thực hiện, mã trường, hành động...'
              }
            />
          </label>

          {logType === 'webhook' && (
            <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid #DFD3B6', background: '#FFFDF7' }}>
              <option value="">Mọi trạng thái xử lý</option>
              <option value="PROCESSED">Đã đồng bộ thành công (PROCESSED)</option>
              <option value="RECEIVED_RAW">Chưa ánh xạ mã ID (RECEIVED_RAW)</option>
              <option value="FAILED">Lỗi xử lý (FAILED)</option>
            </select>
          )}

          {logType === 'platform' && (
            <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid #DFD3B6', background: '#FFFDF7' }}>
              <option value="">Tất cả thao tác SuperAdmin</option>
              <option value="CLEAN_SCHOOL_TRANSACTIONS">Dọn dữ liệu phát sinh trường</option>
              <option value="WIPE_SCHOOL_BLANK">Xóa trắng toàn bộ dữ liệu trường</option>
              <option value="DELETE_SCHOOL_PERMANENTLY">Xóa vĩnh viễn Trường học</option>
              <option value="CREATE_SCHOOL_WITH_ADMIN">Khởi tạo trường mới</option>
              <option value="UPDATE_SCHOOL_CONFIG">Cập nhật cấu hình / Mật khẩu trường</option>
              <option value="SUSPEND_SCHOOL">Tạm ngưng trường học</option>
              <option value="REACTIVATE_SCHOOL">Kích hoạt mở lại trường</option>
              <option value="SEPARATE_CROSS_SCHOOL_DUPLICATE_ACCOUNTS">Tách tài khoản trùng liên trường</option>
              <option value="ENTER_SCHOOL_WORKSPACE">Truy cập điều hành trường</option>
              <option value="UPDATE_GLOBAL_SYSTEM_SETTINGS">Cập nhật Cấu hình chung</option>
              <option value="UPDATE_SUPERADMIN_PROFILE">Cập nhật hồ sơ SuperAdmin</option>
              <option value="ENABLE_SUPERADMIN_2FA">Bật bảo mật 2 lớp (2FA)</option>
              <option value="DISABLE_SUPERADMIN_2FA">Tắt bảo mật 2 lớp (2FA)</option>
            </select>
          )}
        </div>

        {loadingLogs ? (
          <div className="inline-loader">Đang tải dữ liệu nhật ký...</div>
        ) : (
          <SuperAdminAuditTable logType={logType} logs={logs} />
        )}

        {pagination.totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 22px' }}>
            <small style={{ color: '#64748b' }}>
              Trang {pagination.page} / {pagination.totalPages} ({pagination.total} bản ghi)
            </small>
            <div className="classroom-actions">
              <button type="button" className="button button-secondary" disabled={pagination.page <= 1 || loadingLogs} onClick={() => loadLogs(pagination.page - 1)}>
                ← Trang trước
              </button>
              <button type="button" className="button button-secondary" disabled={pagination.page >= pagination.totalPages || loadingLogs} onClick={() => loadLogs(pagination.page + 1)}>
                Trang sau →
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
