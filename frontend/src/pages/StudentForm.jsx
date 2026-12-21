import { useEffect, useState } from "react";
import { confirmAction } from "../utils/confirmDialog";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import AppShell from "../components/AppShell";
import PageBackBar from "../components/PageBackBar";
import { ForbiddenPage, NotFoundPage } from "../components/routing/RouteStatusPages";
import Icon from "../components/Icon";
import DatePickerInput from "../components/ui/DatePickerInput";
import StudentExcelImportModal from "../components/StudentExcelImportModal";
import ParentalConsentFields from "../components/students/ParentalConsentFields";
import EnrollmentStandardWarnings from "../components/students/EnrollmentStandardWarnings";
import { evaluateStudentEnrollmentWarnings } from "../utils/preschoolEnrollmentStandards";
import { createStudent, getStudent, updateStudent } from "../api/students";
import api from "../api/axiosConfig";
import { toVietnamDateInput } from "../utils/dateHelpers";
import {
  validateVietnamesePersonName,
  validateVietnamesePhoneStrict,
  validateVietnameseAddress,
} from "../utils/vietnamInputValidators";
import { ETHNICITY_OPTIONS, SCHOOL_YEAR_OPTIONS } from "../utils/preschoolOptions";
import {
  HEALTH_DECLARATION_STATUS,
  getEffectiveStudentAllergies,
  getEffectiveStudentDisease,
  normalizeAllergiesDeclaration,
  normalizeDietaryDeclaration,
  normalizeMedicalDeclaration,
  resolveStudentHealthStatuses,
} from "../utils/healthDeclarationNormalizer";
import {
  formatSingleAllergyDisplay,
  isStandardAllergenCode,
} from "../utils/allergenFormatter";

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

const SEVERITY_OPTIONS = [
  { value: "mild", label: "Nhẹ (Mẩn đỏ nhẹ)" },
  { value: "moderate", label: "Vừa (Cần thay món)" },
  { value: "severe", label: "Nặng (Kiêng tuyệt đối)" },
  { value: "anaphylaxis", label: "Nguy cơ sốc phản vệ (Cần Y tế giám sát)" },
];

const DIETARY_RESTRICTION_OPTIONS = [
  { value: "vegetarian", label: "Ăn chay trường" },
  { value: "vegetarian_lunar", label: "Ăn chay ngày Rằm / Mùng 1" },
  { value: "no_pork", label: "Chế độ ăn không thịt lợn" },
  { value: "no_beef", label: "Chế độ ăn không thịt bò" },
  { value: "no_seafood", label: "Chế độ ăn không hải sản (Tôm, cua, cá, nhuyễn thể)" },
  { value: "no_allium", label: "Kiêng hành, tỏi, hẹ" },
  { value: "low_sugar_no_spicy", label: "Hạn chế đường, không gia vị cay" },
  { value: "g6pd_deficiency", label: "Thiếu men G6PD (Kiêng đậu tằm, bạc hà)" },
];

const FOOD_TEXTURE_OPTIONS = [
  { value: "regular", label: "Cơm thường (Theo lứa tuổi lớp)" },
  { value: "soft_rice", label: "Cơm nát / Thức ăn hầm mềm" },
  { value: "porridge_pureed", label: "Ăn cháo / Đồ xay nhuyễn riêng" },
];

const BLOOD_TYPE_OPTIONS = ["", "A", "B", "AB", "O", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const empty = {
  studentCode: "",
  attendanceCardId: "",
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
  allergenSeverities: {},
  preservedVerbatimAllergies: [],
  allergyNote: "",
  dietaryRestrictions: [],
  dietaryNote: "",
  foodTexture: "regular",
  mealProvisionMode: "school_kitchen",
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
  const [accessBlockStatus, setAccessBlockStatus] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [excelImported, setExcelImported] = useState(false);
  const editing = Boolean(id);
  const [guardianConsentConfirmed, setGuardianConsentConfirmed] = useState(false);
  const [consentDetails, setConsentDetails] = useState({
    guardianName: "",
    guardianRelationship: "mother",
    consentMethod: "paper_enrollment_form",
    consentedDate: "",
    evidenceFileUrl: ""
  });
  const [hasSpecialDietOrAllergy, setHasSpecialDietOrAllergy] = useState(false);
  const [confirmedNoAllergy, setConfirmedNoAllergy] = useState(false);
  const [confirmedNoMedical, setConfirmedNoMedical] = useState(false);

  const storedUser = (() => {
    try {
      return getStoredUser() || {};
    } catch {
      return {};
    }
  })();
  const role = storedUser.role || "";
  const userPosition = String(storedUser.position || storedUser.employeeInfo?.position || "").trim().toLowerCase();
  const isSupervisorTeacher = role === "teacher" && ["head_teacher", "youth_leader", "general_supervisor"].includes(userPosition);
  const manager = ["admin", "principal"].includes(role) || isSupervisorTeacher;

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

  const handleSafeBack = async () => {
    if (
      isDirty &&
      !saving &&
      !(await confirmAction("Bạn đang nhập dở thông tin học sinh. Bạn có chắc muốn quay lại mà chưa lưu không?"))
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
    let cancelled = false;
    (async () => {
      try {
        const studentRes = editing ? await getStudent(id) : null;
        const classRes = await api.get("/classrooms").catch(() => ({ data: { data: [] } }));
        if (cancelled) return;
        setAccessBlockStatus(0);
        setClasses(classRes.data?.data || []);
        if (!studentRes) return;
        const data = studentRes.data.data;
        const cleanAllergies = getEffectiveStudentAllergies(data);
        const cleanDisease = getEffectiveStudentDisease(data);
        const cleanDietary = normalizeDietaryDeclaration(data);
        const healthStatuses = resolveStudentHealthStatuses(data);
        const standardCodes = [];
        const severityMap = {};
        const preservedVerbatimAllergies = [];
        const otherNotes = [];
        cleanAllergies.forEach((item) => {
          const rawAl = String(item.allergen || "").trim();
          if (isStandardAllergenCode(rawAl) && !item.note) {
            const code = rawAl.toLowerCase();
            if (!standardCodes.includes(code)) standardCodes.push(code);
            severityMap[code] = item.severity || "moderate";
          } else if (/^kh[aá]c$|^other$/i.test(rawAl) && item.note) {
            otherNotes.push(item.note);
            severityMap.other = item.severity || "moderate";
          } else {
            preservedVerbatimAllergies.push({
              allergen: rawAl,
              severity: item.severity || "moderate",
              note: item.note || "",
            });
          }
        });
        const existingParents = Array.isArray(data.parents) ? data.parents : [];
        const p1 = existingParents[0] || {};
        const p2 = existingParents[1] || {};
        if (data.parentalConsent?.consented && data.parentalConsent?.consentMethod !== "excel_batch_verified") {
          setGuardianConsentConfirmed(true);
          setConsentDetails({
            guardianName: data.parentalConsent.guardianName || p1.fullName || "",
            guardianRelationship: data.parentalConsent.guardianRelationship || p1.relationship || "mother",
            consentMethod: data.parentalConsent.consentMethod || "paper_enrollment_form",
            consentedDate: data.parentalConsent.consentedAt ? toDate(data.parentalConsent.consentedAt) : "",
            evidenceFileUrl: data.parentalConsent.evidenceFileUrl || ""
          });
        } else {
          setGuardianConsentConfirmed(false);
          setConsentDetails((prev) => ({
            ...prev,
            guardianName: p1.fullName || "",
            guardianRelationship: p1.relationship || "mother"
          }));
        }
        const existingDietList = cleanDietary.dietaryRestrictions;
        const hasExistingSpecialDiet =
          standardCodes.length > 0 ||
          preservedVerbatimAllergies.length > 0 ||
          otherNotes.length > 0 ||
          existingDietList.length > 0 ||
          Boolean(cleanDietary.dietaryNote) ||
          (cleanDietary.foodTexture && cleanDietary.foodTexture !== "regular") ||
          (cleanDietary.mealProvisionMode && cleanDietary.mealProvisionMode !== "school_kitchen");
        setHasSpecialDietOrAllergy(hasExistingSpecialDiet);
        setConfirmedNoAllergy(healthStatuses.allergyStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE);
        setConfirmedNoMedical(healthStatuses.medicalStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE);
        setForm((old) => ({
          ...old,
          ...data,
          attendanceCardId: data.attendanceCardId || "",
          identityCode: data.identityCode || "",
          healthInsuranceCode: data.healthInsuranceCode || "",
          bloodType: data.bloodType || "",
          nickname: data.nickname || "",
          ethnicity: data.ethnicity || "Kinh",
          birthDate: toDate(data.birthDate),
          admissionDate: toDate(data.admissionDate),
          allergens: standardCodes,
          allergenSeverities: severityMap,
          preservedVerbatimAllergies,
          allergyNote: otherNotes.join("; "),
          dietaryRestrictions: existingDietList,
          dietaryNote: cleanDietary.dietaryNote,
          foodTexture: cleanDietary.foodTexture || "regular",
          mealProvisionMode: cleanDietary.mealProvisionMode || "school_kitchen",
          diseaseName: cleanDisease?.name || "",
          diseaseDescription: cleanDisease?.description || "",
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
      } catch (err) {
        if (cancelled) return;
        const httpStatus = err.response?.status || 0;
        if (httpStatus === 403 || httpStatus === 404) {
          setAccessBlockStatus(httpStatus);
        }
        setError(err.response?.data?.message || "Không thể tải dữ liệu biểu mẫu học sinh.");
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    })();
    return () => {
      cancelled = true;
    };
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

    // Kiểm duyệt Họ tên học sinh, Địa chỉ & Họ tên / SĐT Phụ huynh chuẩn 10 số Việt Nam [P1-12]
    if (manager || !editing) {
      const stuNameCheck = validateVietnamesePersonName(form.fullName, { fieldLabel: "Họ và tên học sinh" });
      if (!stuNameCheck.valid) {
        setError(stuNameCheck.message);
        return;
      }
      if (String(form.address || "").trim()) {
        const stuAddrCheck = validateVietnameseAddress(form.address, { fieldLabel: "Địa chỉ học sinh", maxLength: 500 });
        if (!stuAddrCheck.valid) {
          setError(stuAddrCheck.message);
          return;
        }
      }
      const p1HasAny = Boolean(form.parent1Name.trim() || form.parent1Phone.trim() || form.parent1Email.trim());
      if (p1HasAny && (!form.parent1Name.trim() || (!form.parent1Phone.trim() && !form.parent1Email.trim()))) {
        setError("Phụ huynh 1: Vui lòng nhập Họ tên kèm Số điện thoại hoặc Email (hoặc để trống cả nhóm).");
        return;
      }
      if (form.parent1Name.trim()) {
        const p1NameCheck = validateVietnamesePersonName(form.parent1Name, { fieldLabel: "Họ tên Phụ huynh 1" });
        if (!p1NameCheck.valid) {
          setError(p1NameCheck.message);
          return;
        }
      }
      if (form.parent1Phone.trim()) {
        const p1PhoneCheck = validateVietnamesePhoneStrict(form.parent1Phone, { fieldLabel: "SĐT Phụ huynh 1" });
        if (!p1PhoneCheck.valid) {
          setError(p1PhoneCheck.message);
          return;
        }
      }
      const p2HasAny = Boolean(form.parent2Name.trim() || form.parent2Phone.trim() || form.parent2Email.trim());
      if (p2HasAny && (!form.parent2Name.trim() || (!form.parent2Phone.trim() && !form.parent2Email.trim()))) {
        setError("Phụ huynh 2: Vui lòng nhập Họ tên kèm Số điện thoại hoặc Email (hoặc để trống cả nhóm).");
        return;
      }
      if (form.parent2Name.trim()) {
        const p2NameCheck = validateVietnamesePersonName(form.parent2Name, { fieldLabel: "Họ tên Phụ huynh 2" });
        if (!p2NameCheck.valid) {
          setError(p2NameCheck.message);
          return;
        }
      }
      if (form.parent2Phone.trim()) {
        const p2PhoneCheck = validateVietnamesePhoneStrict(form.parent2Phone, { fieldLabel: "SĐT Phụ huynh 2" });
        if (!p2PhoneCheck.valid) {
          setError(p2PhoneCheck.message);
          return;
        }
      }
      if (form.emergencyPhone.trim()) {
        const emPhoneCheck = validateVietnamesePhoneStrict(form.emergencyPhone, { fieldLabel: "SĐT liên hệ khẩn cấp" });
        if (!emPhoneCheck.valid) {
          setError(emPhoneCheck.message);
          return;
        }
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
      const teacherUpdateFields = [
        "avatar",
        "notes",
        "healthInsuranceCode",
        "bloodType",
        "nickname",
        "foodTexture",
        "dietaryNote",
        "mealProvisionMode",
      ];
      const managerFields = [
        ...teacherCreateFields,
        "attendanceCardId",
        "admissionDate",
        "schoolYear",
      ];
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
      if (manager || !editing) {
        if (!editing && manager) data.status = form.status;
        const rawFormAllergies = [
          ...(form.preservedVerbatimAllergies || []),
          ...form.allergens.map((allergen) => ({
            allergen,
            severity: form.allergenSeverities?.[allergen] || "moderate",
          })),
        ];
        if (form.allergyNote.trim()) {
          rawFormAllergies.push({
            allergen: "Khác",
            severity: form.allergenSeverities?.other || "moderate",
            note: form.allergyNote.trim(),
          });
        }
        const normAllergy = normalizeAllergiesDeclaration(rawFormAllergies, {
          explicitConfirmedNone: confirmedNoAllergy,
        });
        const normDiet = normalizeDietaryDeclaration({
          dietaryRestrictions: form.dietaryRestrictions,
          dietaryNote: form.dietaryNote,
          foodTexture: form.foodTexture,
          mealProvisionMode: form.mealProvisionMode,
        });
        const normMedical = normalizeMedicalDeclaration(
          {
            name: form.diseaseName,
            description: form.diseaseDescription,
          },
          { explicitConfirmedNone: confirmedNoMedical }
        );
        data.allergies = normAllergy.allergies;
        data.dietaryRestrictions = normDiet.dietaryRestrictions;
        data.dietaryNote = normDiet.dietaryNote;
        data.foodTexture = normDiet.foodTexture;
        data.mealProvisionMode = normDiet.mealProvisionMode;
        data.disease = normMedical.disease;
        data.healthDeclarations = {
          allergyStatus: normAllergy.status,
          medicalStatus: normMedical.status,
          dietaryStatus: normDiet.status,
        };
        const fallbackParent = builtParents[0];
        data.emergencyContact = {
          name: form.emergencyName.trim() || fallbackParent?.fullName || "",
          phone: form.emergencyPhone.trim() || fallbackParent?.phone || "",
        };
      }
      if (guardianConsentConfirmed) {
        const effectiveGuardian =
          String(consentDetails.guardianName || form.parent1FullName || form.parent2FullName || "").trim();
        if (!effectiveGuardian) {
          setError("Vui lòng nhập họ tên Cha/Mẹ hoặc Người giám hộ đã ký đồng thuận xử lý dữ liệu của trẻ.");
          setSaving(false);
          return;
        }
        data.parentalConsent = {
          consented: true,
          guardianName: effectiveGuardian,
          guardianRelationship: consentDetails.guardianRelationship || form.parent1Relationship || "mother",
          consentMethod: consentDetails.consentMethod || "paper_enrollment_form",
          ...(consentDetails.consentedDate
            ? { consentedAt: new Date(`${consentDetails.consentedDate}T09:00:00+07:00`).toISOString() }
            : {}),
          evidenceFileUrl: String(consentDetails.evidenceFileUrl || "").trim(),
          policyVersion: "LUAT91-2025-ND356-2025"
        };
      } else {
        data.parentalConsent = {
          consented: false,
          policyVersion: "LUAT91-2025-ND356-2025"
        };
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

  const hasAnyAllergyOrDietData =
    form.allergens.length > 0 ||
    Boolean(String(form.allergyNote || "").trim()) ||
    (Array.isArray(form.dietaryRestrictions) && form.dietaryRestrictions.length > 0) ||
    Boolean(String(form.dietaryNote || "").trim()) ||
    (form.foodTexture && form.foodTexture !== "regular") ||
    (form.mealProvisionMode && form.mealProvisionMode !== "school_kitchen");
  const showAllergyAndDietSection = hasSpecialDietOrAllergy || hasAnyAllergyOrDietData;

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
      ) : accessBlockStatus === 403 ? (
        <ForbiddenPage
          title="Bạn không có quyền chỉnh sửa hồ sơ học sinh này"
          customMessage={error || "Học sinh thuộc lớp khác ngoài phạm vi phân công của bạn."}
          backTo={listFallbackPath}
          backLabel="Về danh sách học sinh"
        />
      ) : accessBlockStatus === 404 ? (
        <NotFoundPage customMessage={error || "Không tìm thấy hồ sơ học sinh yêu cầu."} />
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
            {manager && (
              <label>
                Mã thẻ từ điểm danh / đón trả (RFID)
                <input
                  maxLength="40"
                  placeholder="Quẹt thẻ từ lên đầu đọc USB hoặc nhập mã thẻ (VD: 0008451923)"
                  value={form.attendanceCardId || ""}
                  onChange={(e) => set("attendanceCardId", e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    // Đầu đọc thẻ từ USB HID tự bắn phím Enter sau khi đọc xong UID -> chặn gửi sớm form
                    if (e.key === "Enter") {
                      e.preventDefault();
                    }
                  }}
                />
              </label>
            )}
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
              <DatePickerInput
                required
                disabled={editing && !manager}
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
            {(() => {
              const selectedCls = classes.find((c) => String(c._id) === String(form.classroomId)) || null;
              const liveWarnings = evaluateStudentEnrollmentWarnings({
                birthDate: form.birthDate,
                foodTexture: form.foodTexture,
                classroom: selectedCls,
                addingCount: editing ? 0 : 1,
              });
              return liveWarnings.length > 0 ? (
                <div className="full-width" style={{ gridColumn: "1 / -1" }}>
                  <EnrollmentStandardWarnings warnings={liveWarnings} />
                </div>
              ) : null;
            })()}
            {manager && (
              <>
                <label>
                  Ngày nhập học
                  <DatePickerInput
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
                <div
                  className="form-wide"
                  style={{
                    padding: "12px 16px",
                    borderRadius: 12,
                    background: showAllergyAndDietSection ? "#FFFBEB" : "#FAF7F0",
                    border: showAllergyAndDietSection ? "1.5px solid #F59E0B" : "1px solid #DFD3B6",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap"
                  }}
                >
                  <label
                    style={{
                      display: "inline-flex",
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      margin: 0,
                      cursor: "pointer",
                      fontWeight: 800,
                      fontSize: 14.5,
                      color: "#0F172A"
                    }}
                  >
                    <input
                      type="checkbox"
                      role="switch"
                      aria-checked={showAllergyAndDietSection}
                      checked={showAllergyAndDietSection}
                      onChange={(e) => {
                        const nextChecked = e.target.checked;
                        setHasSpecialDietOrAllergy(nextChecked);
                        if (!nextChecked && hasAnyAllergyOrDietData) {
                          setIsDirty(true);
                          setForm((prev) => ({
                            ...prev,
                            allergens: [],
                            allergenSeverities: {},
                            preservedVerbatimAllergies: [],
                            allergyNote: "",
                            dietaryRestrictions: [],
                            dietaryNote: "",
                            foodTexture: "regular",
                            mealProvisionMode: "school_kitchen"
                          }));
                        }
                      }}
                      style={{ width: 18, height: 18, margin: 0, accentColor: "#D97706" }}
                    />
                    <span>Trẻ có dị ứng / kiêng ăn đặc biệt</span>
                  </label>
                  <small style={{ color: "#475569", fontSize: 12.5 }}>
                    {showAllergyAndDietSection
                      ? "Đang bật khai báo dị ứng thực phẩm & chế độ ăn riêng cho Bếp bán trú"
                      : "Mặc định ăn suất tiêu chuẩn theo lớp — bật nếu trẻ có dị ứng hoặc kiêng ăn"}
                  </small>
                  {!showAllergyAndDietSection && (
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 600, color: "#166534", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={confirmedNoAllergy}
                        onChange={(e) => {
                          setIsDirty(true);
                          setConfirmedNoAllergy(e.target.checked);
                        }}
                        style={{ width: 16, height: 16, margin: 0 }}
                      />
                      <span>Đã xác nhận với phụ huynh: Trẻ không có dị ứng thực phẩm / thuốc</span>
                    </label>
                  )}
                </div>

                {showAllergyAndDietSection && (
                  <>
                    <fieldset className="student-allergy-fieldset form-wide">
                      <legend>1. Dị ứng thực phẩm &amp; Mức độ phản ứng</legend>
                      <p>
                        Chọn dị nguyên và mức độ phản ứng để đối chiếu trực tiếp với thực đơn bán trú và gắn cờ Y tế.
                      </p>
                      <div className="student-allergen-options">
                        {ALLERGEN_OPTIONS.map((allergen) => {
                          const isChecked = form.allergens.includes(allergen.value);
                          return (
                            <div key={allergen.value} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleAllergen(allergen.value)}
                                />
                                {allergen.label}
                              </label>
                              {isChecked && (
                                <select
                                  aria-label={`Mức độ dị ứng ${allergen.label}`}
                                  value={form.allergenSeverities?.[allergen.value] || "moderate"}
                                  onChange={(e) => {
                                    setIsDirty(true);
                                    setForm((prev) => ({
                                      ...prev,
                                      allergenSeverities: {
                                        ...(prev.allergenSeverities || {}),
                                        [allergen.value]: e.target.value,
                                      },
                                    }));
                                  }}
                                  style={{ fontSize: 12, padding: "5px 8px", borderRadius: 8 }}
                                >
                                  {SEVERITY_OPTIONS.map((sv) => (
                                    <option key={sv.value} value={sv.value}>
                                      {sv.label}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {Array.isArray(form.preservedVerbatimAllergies) && form.preservedVerbatimAllergies.length > 0 && (
                        <div style={{ marginBottom: 10, padding: "10px 12px", borderRadius: 10, background: "#FFFBEB", border: "1px solid #FCD34D" }}>
                          <strong style={{ display: "block", fontSize: 12.5, color: "#92400E", marginBottom: 6 }}>
                            Khai báo nguyên văn từ hồ sơ phụ huynh (được giữ nguyên 100% chất gây dị ứng):
                          </strong>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            {form.preservedVerbatimAllergies.map((entry, idx) => (
                              <span
                                key={`${entry.allergen}-${idx}`}
                                style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 999, background: "#FFFFFF", border: "1px solid #F59E0B", fontSize: 12.5, fontWeight: 700, color: "#78350F" }}
                              >
                                <span>{formatSingleAllergyDisplay(entry, { includeSeverity: true })}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsDirty(true);
                                    setForm((prev) => ({
                                      ...prev,
                                      preservedVerbatimAllergies: (prev.preservedVerbatimAllergies || []).filter((_, i) => i !== idx),
                                    }));
                                  }}
                                  style={{ border: "none", background: "#FEE2E2", color: "#991B1B", borderRadius: "50%", width: 18, height: 18, cursor: "pointer", fontWeight: 800, lineHeight: 1, padding: 0 }}
                                  title="Gỡ khai báo này"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      <label className="student-allergy-note">
                        Dị nguyên thực phẩm / thuốc đặc hiệu khác (nếu ngoài 10 nhóm trên)
                        <textarea
                          value={form.allergyNote}
                          onChange={(e) => set("allergyNote", e.target.value)}
                          placeholder="Ví dụ: Dị ứng kiwi, dị ứng kháng sinh nhóm Penicillin..."
                          maxLength="500"
                        />
                      </label>
                      {form.allergens.length > 0 && (
                        <small className="student-allergy-selection">
                          Đã chọn dị ứng:{" "}
                          {form.allergens
                            .map(
                              (code) =>
                                `${labelAllergen(code)} (${
                                  SEVERITY_OPTIONS.find((s) => s.value === (form.allergenSeverities?.[code] || "moderate"))
                                    ?.label || "Vừa"
                                })`
                            )
                            .join(" · ")}
                        </small>
                      )}
                    </fieldset>

                    <fieldset className="student-allergy-fieldset form-wide">
                      <legend>2. Chế độ ăn kiêng riêng &amp; Độ mềm thức ăn</legend>
                      <p>
                        Ghi nhận chế độ ăn riêng (tuân thủ Nghị định 356/2025/NĐ-CP) để Bếp kiểm tra thực đơn tuần và chuẩn bị khay riêng.
                      </p>
                      <div className="student-allergen-options">
                        {DIETARY_RESTRICTION_OPTIONS.map((opt) => {
                          const checked = (form.dietaryRestrictions || []).includes(opt.value);
                          return (
                            <label key={opt.value}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setIsDirty(true);
                                  setForm((prev) => {
                                    const cur = prev.dietaryRestrictions || [];
                                    return {
                                      ...prev,
                                      dietaryRestrictions: checked
                                        ? cur.filter((x) => x !== opt.value)
                                        : [...cur, opt.value],
                                    };
                                  });
                                }}
                              />
                              {opt.label}
                            </label>
                          );
                        })}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, marginTop: 10 }}>
                        <label>
                          Độ mềm / kết cấu suất ăn của trẻ
                          <select
                            value={form.foodTexture || "regular"}
                            onChange={(e) => set("foodTexture", e.target.value)}
                          >
                            {FOOD_TEXTURE_OPTIONS.map((tx) => (
                              <option key={tx.value} value={tx.value}>
                                {tx.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Nguồn chuẩn bị suất ăn (Báo Bếp)
                          <select
                            value={form.mealProvisionMode || "school_kitchen"}
                            onChange={(e) => set("mealProvisionMode", e.target.value)}
                          >
                            <option value="school_kitchen">Ăn suất Bếp bán trú (Tách khay riêng khi trúng dị ứng)</option>
                            <option value="bring_own_meal">Bé tự mang đồ ăn gia đình — Cắt khỏi suất Bếp nấu</option>
                          </select>
                        </label>
                        <label>
                          Ghi chú chế độ ăn thêm cho Bếp
                          <input
                            maxLength={500}
                            value={form.dietaryNote || ""}
                            onChange={(e) => set("dietaryNote", e.target.value)}
                            placeholder="VD: Cắt nhỏ thịt, múc riêng trước khi nêm hành..."
                          />
                        </label>
                      </div>
                    </fieldset>
                  </>
                )}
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
            <ParentalConsentFields
              consented={guardianConsentConfirmed}
              onToggleConsented={(checked) => {
                setGuardianConsentConfirmed(checked);
                if (error) setError("");
              }}
              details={consentDetails}
              onChangeDetails={setConsentDetails}
              fallbackGuardianName={form.parent1FullName || form.parent2FullName || ""}
              fallbackRelationship={form.parent1Relationship || "mother"}
            />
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
              disabled={saving || loadingInitial}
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
