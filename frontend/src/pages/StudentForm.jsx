import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import AppShell from "../components/AppShell";
import PageBackBar from "../components/PageBackBar";
import Icon from "../components/Icon";
import StudentExcelImportModal from "../components/StudentExcelImportModal";
import { createStudent, getStudent, updateStudent } from "../api/students";
import api from "../api/axiosConfig";
import { toVietnamDateInput } from "../utils/dateHelpers";
import { ETHNICITY_OPTIONS, SCHOOL_YEAR_OPTIONS } from "../utils/preschoolOptions";

import { getStoredUser } from "../utils/storage";
const ALLERGEN_OPTIONS = [
  { value: "gluten", label: "Gluten / lúa mì" },
  { value: "crustacean", label: "Giáp xác (tôm, cua)" },
  { value: "fish", label: "Cá" },
  { value: "egg", label: "Trứng" },
  { value: "milk", label: "Sữa" },
  { value: "peanut", label: "Đậu phộng / lạc" },
  { value: "soy", label: "Đậu nành" },
  { value: "sesame", label: "Mè / vừng" },
  { value: "tree_nut", label: "Hạt cây (hạnh nhân, điều...)" },
  { value: "mollusc", label: "Nhuyễn thể (nghêu, sò, mực...)" },
];

const ALLERGEN_ALIASES = {
  gluten: ["gluten", "lúa mì", "bột mì"],
  crustacean: ["giáp xác", "tôm", "cua", "hải sản"],
  fish: ["cá"],
  egg: ["trứng"],
  milk: ["sữa", "sữa bò"],
  peanut: ["đậu phộng", "lạc"],
  soy: ["đậu nành"],
  sesame: ["mè", "vừng"],
  tree_nut: ["hạt cây", "hạnh nhân", "hạt điều", "óc chó"],
  mollusc: ["nhuyễn thể", "nghêu", "sò", "ốc", "mực"],
};

const BLOOD_TYPE_OPTIONS = ["", "A", "B", "AB", "O", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const empty = {
  studentCode: "",
  identityCode: "",
  healthInsuranceCode: "",
  bloodType: "",
  fullName: "",
  nickname: "",
  birthDate: "",
  gender: "male",
  classroomId: "",
  admissionDate: "",
  schoolYear: "2026-2027",
  status: "enrolled",
  address: "",
  nationality: "Việt Nam",
  ethnicity: "Kinh",
  birthPlace: "",
  notes: "",
  allergens: [],
  allergyNote: "",
  diseaseName: "",
  diseaseDescription: "",
  parent1Name: "",
  parent1Phone: "",
  parent1Email: "",
  parent1Relationship: "father",
  parent2Name: "",
  parent2Phone: "",
  parent2Email: "",
  parent2Relationship: "mother",
  emergencyName: "",
  emergencyPhone: "",
};

const toDate = (value) => toVietnamDateInput(value);

const normalizeAllergen = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  return (
    Object.entries(ALLERGEN_ALIASES).find(([, aliases]) =>
      aliases.some((alias) => normalized === alias || normalized.includes(alias)),
    )?.[0] || ""
  );
};

const labelAllergen = (value) =>
  ALLERGEN_OPTIONS.find((item) => item.value === value)?.label || value;

export default function StudentForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [form, setForm] = useState(empty);
  const [isDirty, setIsDirty] = useState(false);
  const [classes, setClasses] = useState([]);
  const [loadingInitial, setLoadingInitial] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [excelImported, setExcelImported] = useState(false);
  const editing = Boolean(id);
  const [guardianConsentConfirmed, setGuardianConsentConfirmed] = useState(Boolean(id));

  const role = (() => {
    try {
      return getStoredUser()?.role || "";
    } catch {
      return "";
    }
  })();
  const manager = ["admin", "principal"].includes(role);

  // Xác định đích quay lại an toàn tuyệt đối (không bao giờ đẩy người dùng văng ra ngoài tab trình duyệt)
  const listFallbackPath =
    typeof location.state?.listReturnTo === "string" && location.state.listReturnTo.startsWith("/students")
      ? location.state.listReturnTo
      : typeof location.state?.returnTo === "string" && !editing && location.state.returnTo.startsWith("/")
        ? location.state.returnTo
        : "/students";

  const safeBackTarget = editing
    ? typeof location.state?.returnTo === "string" && location.state.returnTo.startsWith("/")
      ? location.state.returnTo
      : `/students/${id}`
    : listFallbackPath;

  const handleSafeBack = () => {
    if (
      isDirty &&
      !saving &&
      !window.confirm("Bạn đang nhập dở thông tin học sinh. Bạn có chắc muốn quay lại mà chưa lưu không?")
    ) {
      return;
    }
    if (editing && location.state?.listReturnTo) {
      navigate(safeBackTarget, { state: { returnTo: location.state.listReturnTo } });
    } else {
      navigate(safeBackTarget);
    }
  };

  useEffect(() => {
    Promise.all([
      api.get("/classrooms"),
      editing ? getStudent(id) : Promise.resolve(null),
    ])
      .then(([classRes, studentRes]) => {
        setClasses(classRes.data.data || []);
        if (!studentRes) return;
        const data = studentRes.data.data;
        const normalized = (data.allergies || []).map((item) => ({
          ...item,
          code: normalizeAllergen(item.allergen),
        }));
        const standardCodes = [
          ...new Set(normalized.map((item) => item.code).filter(Boolean)),
        ];
        const otherNotes = normalized
          .filter((item) => !item.code)
          .map((item) => [item.allergen, item.note].filter(Boolean).join(": "))
          .filter(Boolean);
        const existingParents = Array.isArray(data.parents) ? data.parents : [];
        const p1 = existingParents[0] || {};
        const p2 = existingParents[1] || {};
        setForm((old) => ({
          ...old,
          ...data,
          identityCode: data.identityCode || "",
          healthInsuranceCode: data.healthInsuranceCode || "",
          bloodType: data.bloodType || "",
          nickname: data.nickname || "",
          ethnicity: data.ethnicity || "Kinh",
          birthDate: toDate(data.birthDate),
          admissionDate: toDate(data.admissionDate),
          allergens: standardCodes,
          allergyNote: otherNotes.join("; "),
          diseaseName: data.disease?.name || "",
          diseaseDescription: data.disease?.description || "",
          parent1Name: p1.fullName || "",
          parent1Phone: p1.phone || "",
          parent1Email: p1.email || "",
          parent1Relationship: p1.relationship || "father",
          parent2Name: p2.fullName || "",
          parent2Phone: p2.phone || "",
          parent2Email: p2.email || "",
          parent2Relationship: p2.relationship || "mother",
          emergencyName: data.emergencyContact?.name || p1.fullName || "",
          emergencyPhone: data.emergencyContact?.phone || p1.phone || "",
        }));
        setIsDirty(false);
      })
      .catch(() => setError("Không thể tải dữ liệu biểu mẫu học sinh."))
      .finally(() => setLoadingInitial(false));
  }, [id, editing]);

  const set = (key, value) => {
    setIsDirty(true);
    setForm((old) => ({ ...old, [key]: value }));
  };

  const toggleAllergen = (code) => {
    setIsDirty(true);
    setForm((old) => ({
      ...old,
      allergens: old.allergens.includes(code)
        ? old.allergens.filter((item) => item !== code)
        : [...old.allergens, code],
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving || loadingInitial) return;

    // Ngăn chặn mất dữ liệu phụ huynh âm thầm nếu người dùng chỉ điền Tên mà quên SĐT/Email (hoặc ngược lại)
    if (manager || !editing) {
      const p1HasAny = Boolean(form.parent1Name.trim() || form.parent1Phone.trim() || form.parent1Email.trim());
      if (p1HasAny && (!form.parent1Name.trim() || (!form.parent1Phone.trim() && !form.parent1Email.trim()))) {
        setError("Phụ huynh 1: Vui lòng nhập Họ tên kèm Số điện thoại hoặc Email (hoặc để trống cả nhóm).");
        return;
      }
      const p2HasAny = Boolean(form.parent2Name.trim() || form.parent2Phone.trim() || form.parent2Email.trim());
      if (p2HasAny && (!form.parent2Name.trim() || (!form.parent2Phone.trim() && !form.parent2Email.trim()))) {
        setError("Phụ huynh 2: Vui lòng nhập Họ tên kèm Số điện thoại hoặc Email (hoặc để trống cả nhóm).");
        return;
      }
    }

    setSaving(true);
    setError("");
    try {
      const teacherCreateFields = [
        "studentCode",
        "identityCode",
        "healthInsuranceCode",
        "bloodType",
        "fullName",
        "nickname",
        "birthDate",
        "gender",
        "address",
        "nationality",
        "ethnicity",
        "birthPlace",
        "avatar",
        "notes",
        "classroomId",
      ];
      const teacherUpdateFields = ["avatar", "notes", "healthInsuranceCode", "bloodType", "nickname"];
      const managerFields = [...teacherCreateFields, "admissionDate", "schoolYear"];
      const fields = manager
        ? managerFields
        : editing
          ? teacherUpdateFields
          : teacherCreateFields;
      const data = Object.fromEntries(fields.map((key) => [key, form[key]]));
      const builtParents = [];
      if (form.parent1Name.trim() && (form.parent1Phone.trim() || form.parent1Email.trim())) {
        builtParents.push({
          fullName: form.parent1Name.trim(),
          phone: form.parent1Phone.trim() || "",
          email: form.parent1Email.trim().toLowerCase() || undefined,
          relationship: form.parent1Relationship || "father",
          isPrimary: true,
        });
      }
      if (form.parent2Name.trim() && (form.parent2Phone.trim() || form.parent2Email.trim())) {
        builtParents.push({
          fullName: form.parent2Name.trim(),
          phone: form.parent2Phone.trim() || "",
          email: form.parent2Email.trim().toLowerCase() || undefined,
          relationship: form.parent2Relationship || "mother",
          isPrimary: builtParents.length === 0,
        });
      }
      if (manager || !editing) {
        if (builtParents.length > 0 || manager) {
          data.parents = builtParents;
        }
      }
      if (manager) {
        if (!editing) data.status = form.status;
        data.allergies = form.allergens.map((allergen) => ({
          allergen,
          severity: "moderate",
        }));
        if (form.allergyNote.trim()) {
          data.allergies.push({
            allergen: "Khác",
            severity: "moderate",
            note: form.allergyNote.trim(),
          });
        }
        data.disease = {
          name: form.diseaseName.trim(),
          description: form.diseaseDescription.trim(),
        };
        const fallbackParent = builtParents[0];
        data.emergencyContact = {
          name: form.emergencyName.trim() || fallbackParent?.fullName || "",
          phone: form.emergencyPhone.trim() || fallbackParent?.phone || "",
        };
      }
      if (!editing && !guardianConsentConfirmed) {
        setError(
          "Vui lòng tích xác nhận Nhà trường đã nhận được sự đồng ý của Cha/Mẹ/Người giám hộ về xử lý dữ liệu trẻ em theo Điều 20 Nghị định 13/2023/NĐ-CP."
        );
        setSaving(false);
        return;
      }
      if (editing) {
        await updateStudent(id, data);
        setIsDirty(false);
        navigate(`/students/${id}`, {
          state: location.state?.listReturnTo ? { returnTo: location.state.listReturnTo } : undefined,
        });
      } else {
        await createStudent(data);
        setIsDirty(false);
        navigate(listFallbackPath);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Không thể lưu hồ sơ học sinh.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title={editing ? "Chỉnh sửa Hồ sơ Học sinh" : "Thêm Hồ sơ Học sinh"}
      subtitle={
        editing
          ? "Cập nhật thông tin cá nhân, bảo hiểm y tế, dị ứng và liên hệ phụ huynh của học sinh."
          : "Khai báo hồ sơ học sinh mới hoặc nhập nhanh cả lớp từ tệp Excel."
      }
      actions={
        <div className="toolbar-buttons">
          <button type="button" className="button button-secondary" onClick={handleSafeBack}>
            <Icon name="arrowLeft" size={16} />
            {editing ? "Quay lại hồ sơ" : "Quay lại danh sách"}
          </button>
          {!editing && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setShowExcelModal(true)}
            >
              <Icon name="upload" size={16} /> Nhập từ Excel
            </button>
          )}
        </div>
      }
    >
      <PageBackBar
        to={safeBackTarget}
        label={editing ? "Quay lại hồ sơ học sinh" : "Quay lại danh sách học sinh"}
        confirmBeforeLeave={isDirty && !saving}
        breadcrumbs={
          editing
            ? [
              { label: "Danh sách học sinh", to: listFallbackPath },
              { label: form.fullName || "Hồ sơ học sinh", to: `/students/${id}` },
              { label: "Chỉnh sửa thông tin" },
            ]
            : [
              { label: "Danh sách học sinh", to: listFallbackPath },
              { label: "Thêm hồ sơ học sinh mới" },
            ]
        }
      />

      {editing && loadingInitial ? (
        <section className="content-card student-form">
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang tải dữ liệu hồ sơ học sinh...
          </div>
        </section>
      ) : (
        <form className="content-card student-form" onSubmit={submit}>
          <div className="card-heading" style={{ padding: "0 0 18px" }}>
            <div>
              <p className="card-kicker">HỒ SƠ HỌC SINH</p>
              <h2>{editing ? `Cập nhật thông tin: ${form.fullName || ""}` : "Tạo hồ sơ học sinh mới"}</h2>
            </div>
            {!editing && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setShowExcelModal(true)}
              >
                <Icon name="upload" size={16} /> Nhập danh sách từ Excel
              </button>
            )}
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="student-form-grid">
            <label>
              Mã ID học sinh / Máy chấm công (Int)
              <input
                disabled={editing && !manager}
                maxLength="30"
                placeholder="Để trống tự cấp chuẩn niên khóa (VD: 26270001 — Hikvision/ZKTeco)"
                value={form.studentCode || ""}
                onChange={(e) => set("studentCode", e.target.value)}
              />
            </label>
            <label>
              Mã định danh học sinh
              <input
                disabled={editing && !manager}
                maxLength="40"
                placeholder="Mã định danh cá nhân / Bộ GD&ĐT (nếu có)"
                value={form.identityCode || ""}
                onChange={(e) => set("identityCode", e.target.value)}
              />
            </label>
            <label>
              Số thẻ Bảo hiểm Y tế (BHYT)
              <input
                maxLength="30"
                placeholder="VD: TE1012600012345"
                value={form.healthInsuranceCode || ""}
                onChange={(e) => set("healthInsuranceCode", e.target.value.toUpperCase())}
              />
            </label>
            <label>
              Nhóm máu
              <select
                value={form.bloodType || ""}
                onChange={(e) => set("bloodType", e.target.value)}
              >
                {BLOOD_TYPE_OPTIONS.map((bt) => (
                  <option key={bt || "unknown"} value={bt}>
                    {bt ? `Nhóm máu ${bt}` : "Chưa xác định"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Họ và tên *
              <input
                required
                disabled={editing && !manager}
                maxLength="120"
                value={form.fullName}
                onChange={(e) => set("fullName", e.target.value)}
              />
            </label>
            <label>
              Tên thân mật ở nhà (Biệt danh của bé)
              <input
                maxLength="50"
                placeholder="VD: Bánh Mì, Sóc, Bơ, Rô, Pip..."
                value={form.nickname || ""}
                onChange={(e) => set("nickname", e.target.value)}
              />
            </label>
            <label>
              Ngày sinh *
              <input
                required
                disabled={editing && !manager}
                type="date"
                value={form.birthDate}
                onChange={(e) => set("birthDate", e.target.value)}
              />
            </label>
            <label>
              Giới tính
              <select
                disabled={editing && !manager}
                value={form.gender}
                onChange={(e) => set("gender", e.target.value)}
              >
                <option value="male">Nam</option>
                <option value="female">Nữ</option>
              </select>
            </label>
            <label>
              Lớp học *
              <select
                required
                value={form.classroomId}
                onChange={(e) => set("classroomId", e.target.value)}
                disabled={editing && !manager}
              >
                <option value="">Chọn lớp học</option>
                {classes.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            {manager && (
              <>
                <label>
                  Ngày nhập học
                  <input
                    type="date"
                    value={form.admissionDate}
                    onChange={(e) => set("admissionDate", e.target.value)}
                  />
                </label>
                <label>
                  Năm học
                  <select
                    value={form.schoolYear || "2026-2027"}
                    onChange={(e) => set("schoolYear", e.target.value)}
                  >
                    {[...new Set([form.schoolYear, ...SCHOOL_YEAR_OPTIONS].filter(Boolean))].map((sy) => (
                      <option key={sy} value={sy}>
                        {sy}
                      </option>
                    ))}
                  </select>
                </label>
                {!editing && (
                  <label className="form-wide">
                    Trạng thái khi tạo
                    <select
                      value={form.status}
                      onChange={(e) => set("status", e.target.value)}
                    >
                      <option value="enrolled">
                        Đang theo học — được tính vào sĩ số và Dashboard
                      </option>
                      <option value="pending_admission">
                        Chờ nhập học — lưu hồ sơ, chưa tính sĩ số
                      </option>
                    </select>
                    <small>
                      Với học sinh đã tạo, trạng thái được thay đổi tại trang chi
                      tiết để lưu lịch sử và cập nhật sĩ số đúng quy trình.
                    </small>
                  </label>
                )}
              </>
            )}
            <label className="form-wide">
              Địa chỉ cư trú
              <input
                disabled={editing && !manager}
                maxLength="500"
                value={form.address || ""}
                onChange={(e) => set("address", e.target.value)}
              />
            </label>
            {(manager || !editing) && (
              <>
                <label>
                  Quốc tịch
                  <input
                    value={form.nationality || ""}
                    onChange={(e) => set("nationality", e.target.value)}
                  />
                </label>
                <label>
                  Dân tộc
                  <select
                    value={form.ethnicity || "Kinh"}
                    onChange={(e) => set("ethnicity", e.target.value)}
                  >
                    {[...new Set([form.ethnicity, ...ETHNICITY_OPTIONS].filter(Boolean))].map((eth) => (
                      <option key={eth} value={eth}>
                        {eth}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Nơi sinh
                  <input
                    value={form.birthPlace || ""}
                    onChange={(e) => set("birthPlace", e.target.value)}
                  />
                </label>
                <fieldset className="student-allergy-fieldset form-wide">
                  <legend>Dị ứng / lưu ý ăn uống</legend>
                  <p>
                    Chọn dị nguyên chuẩn để hệ thống đối chiếu trực tiếp với công
                    thức món ăn bán trú.
                  </p>
                  <div className="student-allergen-options">
                    {ALLERGEN_OPTIONS.map((allergen) => (
                      <label key={allergen.value}>
                        <input
                          type="checkbox"
                          checked={form.allergens.includes(allergen.value)}
                          onChange={() => toggleAllergen(allergen.value)}
                        />
                        {allergen.label}
                      </label>
                    ))}
                  </div>
                  <label className="student-allergy-note">
                    Dị ứng khác hoặc lưu ý chế độ ăn
                    <textarea
                      value={form.allergyNote}
                      onChange={(e) => set("allergyNote", e.target.value)}
                      placeholder="Ví dụ: Không dùng mật ong; cần cắt nhỏ thức ăn. Nội dung này hiển thị cho bếp nhưng không thay thế cảnh báo tự động."
                      maxLength="500"
                    />
                  </label>
                  {form.allergens.length > 0 && (
                    <small className="student-allergy-selection">
                      Đã chọn: {form.allergens.map(labelAllergen).join(", ")}
                    </small>
                  )}
                </fieldset>
                <label>
                  Bệnh lý cần lưu ý
                  <input
                    value={form.diseaseName}
                    onChange={(e) => set("diseaseName", e.target.value)}
                    placeholder="Ví dụ: hen suyễn"
                  />
                </label>
                <label>
                  Mô tả / hướng dẫn y tế
                  <input
                    value={form.diseaseDescription}
                    onChange={(e) => set("diseaseDescription", e.target.value)}
                    placeholder="Ví dụ: mang thuốc xịt theo chỉ định"
                  />
                </label>
                <fieldset className="student-allergy-fieldset form-wide">
                  <legend>Thông tin 2 Phụ huynh (Đảm bảo liên lạc dự phòng khi khẩn cấp)</legend>
                  <p>
                    Khai báo cả Phụ huynh 1 và Phụ huynh 2 để nhà trường luôn có số gọi dự phòng khi người thứ nhất không nghe máy.
                  </p>
                  <div className="student-form-grid" style={{ padding: 0 }}>
                    <label>
                      Họ tên Phụ huynh 1
                      <input
                        value={form.parent1Name}
                        onChange={(e) => set("parent1Name", e.target.value)}
                        placeholder="Ví dụ: Nguyễn Văn Hùng"
                      />
                    </label>
                    <label>
                      SĐT Phụ huynh 1
                      <input
                        value={form.parent1Phone}
                        onChange={(e) => set("parent1Phone", e.target.value)}
                        placeholder="09xxxxxxxx"
                      />
                    </label>
                    <label>
                      Hòm thư (Email) Phụ huynh 1
                      <input
                        type="email"
                        value={form.parent1Email}
                        onChange={(e) => set("parent1Email", e.target.value)}
                        placeholder="phuhuynh1@gmail.com"
                      />
                    </label>
                    <label>
                      Quan hệ Phụ huynh 1
                      <select
                        value={form.parent1Relationship}
                        onChange={(e) => set("parent1Relationship", e.target.value)}
                      >
                        <option value="father">Bố</option>
                        <option value="mother">Mẹ</option>
                        <option value="guardian">Người giám hộ</option>
                      </select>
                    </label>
                    <label>
                      Họ tên Phụ huynh 2 (Dự phòng)
                      <input
                        value={form.parent2Name}
                        onChange={(e) => set("parent2Name", e.target.value)}
                        placeholder="Ví dụ: Trần Thị Lan"
                      />
                    </label>
                    <label>
                      SĐT Phụ huynh 2 (Dự phòng)
                      <input
                        value={form.parent2Phone}
                        onChange={(e) => set("parent2Phone", e.target.value)}
                        placeholder="09xxxxxxxx"
                      />
                    </label>
                    <label>
                      Hòm thư (Email) Phụ huynh 2
                      <input
                        type="email"
                        value={form.parent2Email}
                        onChange={(e) => set("parent2Email", e.target.value)}
                        placeholder="phuhuynh2@gmail.com"
                      />
                    </label>
                    <label>
                      Quan hệ Phụ huynh 2
                      <select
                        value={form.parent2Relationship}
                        onChange={(e) => set("parent2Relationship", e.target.value)}
                      >
                        <option value="mother">Mẹ</option>
                        <option value="father">Bố</option>
                        <option value="guardian">Người giám hộ</option>
                      </select>
                    </label>
                  </div>
                </fieldset>
                <label>
                  Người liên hệ khẩn cấp khác
                  <input
                    value={form.emergencyName}
                    onChange={(e) => set("emergencyName", e.target.value)}
                  />
                </label>
                <label>
                  Số điện thoại khẩn cấp khác
                  <input
                    value={form.emergencyPhone}
                    onChange={(e) => set("emergencyPhone", e.target.value)}
                  />
                </label>
              </>
            )}
            <label className="form-wide">
              Ghi chú
              <textarea
                maxLength="2000"
                value={form.notes || ""}
                onChange={(e) => set("notes", e.target.value)}
              />
            </label>
            {!editing && (
              <label
                className="form-wide"
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: "10px",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  background: "#EFFBD9",
                  border: "1px solid #C5E4B3",
                  fontSize: "13px",
                  lineHeight: 1.55,
                  color: "#1E293B",
                  cursor: "pointer"
                }}
              >
                <input
                  type="checkbox"
                  checked={guardianConsentConfirmed}
                  onChange={(e) => {
                    setGuardianConsentConfirmed(e.target.checked);
                    if (e.target.checked && error) setError("");
                  }}
                  style={{ width: "auto", marginTop: "3px", accentColor: "#237B3D" }}
                />
                <span>
                  <strong>Xác nhận đồng thuận dữ liệu trẻ em &amp; phụ huynh (Điều 20 Nghị định 13/2023/NĐ-CP &amp; Luật Trẻ em 2016):</strong>{" "}
                  Nhà trường xác nhận đã thông báo mục đích xử lý dữ liệu (điểm danh, chăm sóc bán trú, cảnh báo dị ứng, đón trả trẻ) và nhận được sự đồng ý của Cha/Mẹ/Người giám hộ; đồng thời sẽ bàn giao Phiếu tài khoản Phụ huynh để gia đình đổi mật khẩu ngay lần đầu đăng nhập.
                </span>
              </label>
            )}
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={handleSafeBack}
            >
              <Icon name="arrowLeft" size={16} />
              {editing ? "Hủy & Quay lại hồ sơ" : "Hủy & Quay lại danh sách"}
            </button>
            <button
              className="button button-primary"
              disabled={saving || loadingInitial || (!editing && !guardianConsentConfirmed)}
            >
              {loadingInitial ? "Đang tải hồ sơ..." : saving ? "Đang lưu..." : "Lưu hồ sơ học sinh"}
            </button>
          </div>
        </form>
      )}

      {showExcelModal && (
        <StudentExcelImportModal
          isOpen={showExcelModal}
          onClose={() => {
            setShowExcelModal(false);
            if (excelImported) {
              setExcelImported(false);
              navigate(listFallbackPath);
            }
          }}
          defaultClassroomId={form.classroomId}
          classrooms={classes}
          onSuccess={() => {
            setExcelImported(true);
          }}
        />
      )}
    </AppShell>
  );
}
