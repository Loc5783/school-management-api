/**
 * @fileoverview Ngăn thu gọn thông tin liên hệ & hạn mức tùy chỉnh trong `QuickCreateSchoolModal`.
 */

/**
 * Khối `<details>` chứa thông tin liên hệ trường học và hạn mức tùy chỉnh (không bắt buộc nhập khi khởi tạo nhanh).
 *
 * @param {object} props
 * @param {object} props.createForm - State form khởi tạo trường
 * @param {Function} props.setCreateForm - Setter cập nhật form
 */
export default function QuickCreateOptionalDrawer({ createForm, setCreateForm }) {
  return (
    <details className="sa-optional-drawer">
      <summary>
        <span>Bổ sung Liên hệ, Địa chỉ hoặc chỉnh trần Cơ sở / Học sinh (không bắt buộc)</span>
        <span style={{ fontSize: 11.5, color: '#64748B' }}>Mở rộng ▾</span>
      </summary>
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="sa-quick-grid-3">
          <label style={{ margin: 0 }}>
            Người đại diện
            <input
              maxLength={120}
              placeholder="VD: Cô Nguyễn Thị Minh"
              value={createForm.representativeName}
              onChange={(e) =>
                setCreateForm((prev) => ({
                  ...prev,
                  representativeName: e.target.value,
                  adminFullName: prev.adminFullName || e.target.value
                }))
              }
            />
          </label>
          <label style={{ margin: 0 }}>
            Số điện thoại
            <input
              type="tel"
              maxLength={25}
              placeholder="VD: 0912 345 678"
              value={createForm.contactPhone}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, contactPhone: e.target.value }))}
            />
          </label>
          <label style={{ margin: 0 }}>
            Email trường
            <input
              type="email"
              placeholder="vanphong@truong.edu.vn"
              value={createForm.contactEmail}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, contactEmail: e.target.value }))}
            />
          </label>
        </div>

        <label style={{ margin: 0 }}>
          Địa chỉ trụ sở trường
          <input
            maxLength={300}
            placeholder="VD: Số 18 Cầu Giấy, Hà Nội (Admin trường có thể cập nhật sau)"
            value={createForm.address}
            onChange={(e) => setCreateForm((prev) => ({ ...prev, address: e.target.value }))}
          />
        </label>

        <div className="sa-quick-grid-3">
          <label style={{ margin: 0 }}>
            Số phân hiệu tối đa
            <input
              type="number"
              min={1}
              max={100}
              value={createForm.maxCampuses}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, maxCampuses: e.target.value }))}
            />
          </label>
          <label style={{ margin: 0 }}>
            Học sinh tối đa
            <input
              type="number"
              min={10}
              max={20000}
              value={createForm.maxStudents}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, maxStudents: e.target.value }))}
            />
          </label>
          <label style={{ margin: 0 }}>
            Nhân sự tối đa
            <input
              type="number"
              min={5}
              max={5000}
              value={createForm.maxStaff}
              onChange={(e) => setCreateForm((prev) => ({ ...prev, maxStaff: e.target.value }))}
            />
          </label>
        </div>
      </div>
    </details>
  );
}
