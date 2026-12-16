'use strict';

/**
 * @fileoverview Sinh dữ liệu Bếp ăn Bán trú, Thực đơn tuần (`Menu`), Chốt suất ăn đồng bộ Điểm danh (`MealServing`),
 * Lưu mẫu thức ăn 24h (`FoodSample` QĐ 1246/BYT), Tài sản & Thông báo (`seedKitchenAndAssets.js`).
 * Giới hạn kích thước <= 350 dòng theo Điều 2 `AGENTS.md`.
 */

const Supplier = require('../../models/zone5_nutrition/Supplier');
const IngredientMaster = require('../../models/zone5_nutrition/IngredientMaster');
const Inventory = require('../../models/zone5_nutrition/Inventory');
const Dish = require('../../models/zone5_nutrition/Dish');
const Menu = require('../../models/zone5_nutrition/Menu');
const MealServing = require('../../models/zone5_nutrition/MealServing');
const FoodSample = require('../../models/zone5_nutrition/FoodSample');
const ItemMaster = require('../../models/zone6_procurement/ItemMaster');
const ProcurementRequest = require('../../models/zone6_procurement/ProcurementRequest');
const Asset = require('../../models/zone6_procurement/Asset');
const InternalAnnouncement = require('../../models/zone2_hr/InternalAnnouncement');
const Notification = require('../../models/zone1_system/Notification');
const { startOfWorkDate, addWorkDays } = require('../../utils/dateHelpers');
const {
  pad2,
  getMondayOfWorkDate,
  getIsoWeekNumber,
  getSchoolYearForDate,
  bulkInsertChunks
} = require('./seedCatalogData');

const DISH_CATALOG = [
  { name: 'Cháo yến mạch thịt bằm', category: 'main_course', calories: 185 },
  { name: 'Phở bò tươi mềm', category: 'main_course', calories: 210 },
  { name: 'Súp gà ngô non nấm hương', category: 'main_course', calories: 175 },
  { name: 'Sữa hạt óc chó hạnh nhân', category: 'beverage', calories: 115 },
  { name: 'Sữa tươi tiệt trùng ít đường', category: 'beverage', calories: 120 },
  { name: 'Cơm mềm cá hồi sốt cam', category: 'main_course', calories: 245 },
  { name: 'Thịt heo viên hầm củ quả', category: 'main_course', calories: 240 },
  { name: 'Ức gà áp chảo sốt nấm', category: 'main_course', calories: 230 },
  { name: 'Bí đỏ xào tỏi non', category: 'stir_fry', calories: 75 },
  { name: 'Su su cà rốt xào thịt nạc', category: 'stir_fry', calories: 85 },
  { name: 'Canh sườn non hầm củ quả', category: 'soup', calories: 110 },
  { name: 'Canh rau ngót thịt bằm', category: 'soup', calories: 90 },
  { name: 'Canh bí đao nấu tôm bóc nõn', category: 'soup', calories: 95, allergens: ['shellfish'] },
  { name: 'Thanh long đỏ cắt hạt lựu', category: 'dessert', calories: 60 },
  { name: 'Đu đủ chín mềm', category: 'dessert', calories: 65 },
  { name: 'Bánh flan trứng sữa tươi', category: 'snack', calories: 145 },
  { name: 'Chè đậu xanh hạt sen', category: 'snack', calories: 150 }
];

function buildSimpleWeekDays(mondayYmd, dishMap, variant = 0) {
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
  const ref = (name) => {
    const d = dishMap[name];
    return { dishId: d._id, dishName: d.name, calories: d.calories, notes: '' };
  };
  const bfPool = ['Cháo yến mạch thịt bằm', 'Phở bò tươi mềm', 'Súp gà ngô non nấm hương'];
  const msPool = ['Sữa hạt óc chó hạnh nhân', 'Sữa tươi tiệt trùng ít đường'];
  const mainPool = ['Cơm mềm cá hồi sốt cam', 'Thịt heo viên hầm củ quả', 'Ức gà áp chảo sốt nấm'];
  const stirPool = ['Bí đỏ xào tỏi non', 'Su su cà rốt xào thịt nạc'];
  const soupPool = ['Canh sườn non hầm củ quả', 'Canh rau ngót thịt bằm', 'Canh bí đao nấu tôm bóc nõn'];
  const desPool = ['Thanh long đỏ cắt hạt lựu', 'Đu đủ chín mềm'];
  const afPool = ['Bánh flan trứng sữa tươi', 'Chè đậu xanh hạt sen'];

  return days.map((dayOfWeek, idx) => {
    const bf = ref(bfPool[(idx + variant) % bfPool.length]);
    const ms = ref(msPool[(idx + variant) % msPool.length]);
    const main = ref(mainPool[(idx + variant) % mainPool.length]);
    const stir = ref(stirPool[(idx + variant) % stirPool.length]);
    const soup = ref(soupPool[(idx + variant) % soupPool.length]);
    const des = ref(desPool[(idx + variant) % desPool.length]);
    const af = ref(afPool[(idx + variant) % afPool.length]);
    const lunchCal = main.calories + stir.calories + soup.calories + des.calories;
    return {
      dayOfWeek,
      date: startOfWorkDate(addWorkDays(mondayYmd, idx)),
      breakfast: { ...bf, items: [bf] },
      morningSnack: { ...ms, items: [ms] },
      lunch: {
        mainDish: { dishId: main.dishId, dishName: main.dishName },
        stirFryDish: { dishId: stir.dishId, dishName: stir.dishName },
        soupDish: { dishId: soup.dishId, dishName: soup.dishName },
        dessert: { dishId: des.dishId, dishName: des.dishName },
        mainDishes: [main],
        stirFryDishes: [stir],
        soupDishes: [soup],
        desserts: [des],
        calories: lunchCal,
        notes: 'Chế biến mềm chuẩn mầm non'
      },
      afternoonSnack: { ...af, items: [af] },
      totalCalories: bf.calories + ms.calories + lunchCal + af.calories
    };
  });
}

async function seedKitchenAssetsAndNotices({ spec, core, todayKey, todayPresentByClass }) {
  const { tenant, usersByKey, classMetas, enrolledEntries, staffUserDocs } = core;
  const now = new Date();

  if (spec.enabledModules.includes('nutrition') && usersByKey.chef) {
    const sup = await Supplier.create({
      tenantId: tenant._id,
      code: `NCC-GF-${spec.shortTag.toUpperCase()}`,
      name: 'Công ty Thực phẩm Hữu cơ GreenFarm',
      phone: '0905123456',
      address: spec.address,
      status: 'active'
    });

    const ingList = await IngredientMaster.insertMany([
      { tenantId: tenant._id, code: 'NL-GAO-ST25', name: 'Gạo thơm ST25 hữu cơ', category: 'dry_grain', unit: 'kg' },
      { tenantId: tenant._id, code: 'NL-CA-HOI', name: 'Phi lê cá hồi tươi Na Uy', category: 'seafood', unit: 'kg' },
      { tenantId: tenant._id, code: 'NL-SUA-TUOI', name: 'Sữa tươi tiệt trùng ít đường', category: 'dairy', unit: 'l' }
    ]);
    await Inventory.insertMany(
      ingList.map((ing, idx) => ({
        tenantId: tenant._id,
        ingredientId: ing._id,
        ingredientName: ing.name,
        batchNumber: `LOT-${spec.shortTag.toUpperCase()}-${pad2(idx + 1)}`,
        quantity: idx === 0 ? 220 : 45,
        unit: ing.unit,
        costPerUnit: idx === 1 ? 410000 : 34000,
        expiryDate: new Date(now.getTime() + (idx === 1 ? 3 : 45) * 86400000),
        supplierId: sup._id,
        supplierName: sup.name,
        storageLocation: idx === 0 ? 'Kho khô kệ A1' : 'Tủ mát chuyên dụng 01',
        status: idx === 1 ? 'near_expiry' : 'available'
      }))
    );

    const dishes = await Dish.insertMany(
      DISH_CATALOG.map((d) => ({
        tenantId: tenant._id,
        name: d.name,
        category: d.category,
        ageGroup: ['all'],
        calories: d.calories,
        servingSizeGram: 120,
        protein: 8,
        fat: 5,
        carbs: 22,
        allergens: d.allergens || [],
        status: 'active'
      }))
    );
    const dishMap = Object.fromEntries(dishes.map((d) => [d.name, d]));

    const curMon = getMondayOfWorkDate(todayKey);
    const nextMon = addWorkDays(curMon, 7);
    const menusBatch = [];
    for (const w of [
      { mon: curMon, status: 'published', variant: 0 },
      { mon: nextMon, status: 'pending_approval', variant: 1 }
    ]) {
      const daysPlan = buildSimpleWeekDays(w.mon, dishMap, w.variant);
      const wNum = getIsoWeekNumber(w.mon);
      const wYear = getSchoolYearForDate(w.mon);
      for (const cm of classMetas) {
        menusBatch.push({
          tenantId: tenant._id,
          classroomId: cm.doc._id,
          className: cm.doc.name,
          schoolYear: wYear,
          weekNumber: wNum,
          startDate: startOfWorkDate(w.mon),
          endDate: startOfWorkDate(addWorkDays(w.mon, 4)),
          dietaryType: 'standard',
          menuScope: 'school_wide',
          sharedGroupKey: `SHARED-${spec.shortTag}-${w.mon}`,
          scopeLabel: 'Thực đơn chung toàn trường (có khay riêng cho trẻ dị ứng)',
          days: daysPlan,
          status: w.status,
          createdBy: usersByKey.chef._id,
          createdByName: usersByKey.chef.profile.fullName,
          approvedBy: w.status === 'published' ? usersByKey.principal._id : undefined,
          approvedByName: w.status === 'published' ? usersByKey.principal.profile.fullName : undefined
        });
      }
    }
    await bulkInsertChunks(Menu, menusBatch);

    const subChef = usersByKey.subChef || usersByKey.chef;
    const servingsBatch = classMetas.map((cm, idx) => {
      const count = todayPresentByClass.get(String(cm.doc._id)) || spec.studentsPerClass - 1;
      const isReceived = idx < Math.ceil(classMetas.length * 0.75);
      return {
        tenantId: tenant._id,
        dateKey: todayKey,
        classroomId: cm.doc._id,
        plannedAtCook: count,
        cookedCount: count,
        deliveredCount: count,
        receivedCount: isReceived ? count : null,
        cookedBy: usersByKey.chef._id,
        deliveredBy: subChef._id,
        receivedBy: isReceived ? cm.homeroom._id : undefined,
        deliveredAt: new Date(`${todayKey}T10:45:00+07:00`),
        receivedAt: isReceived ? new Date(`${todayKey}T11:00:00+07:00`) : undefined
      };
    });
    await MealServing.insertMany(servingsBatch).catch(() => {});

    const totalServings = [...todayPresentByClass.values()].reduce((a, b) => a + b, 0) || enrolledEntries.length;
    const tagUp = spec.shortTag.toUpperCase();
    await FoodSample.insertMany([
      {
        tenantId: tenant._id,
        sampleCode: `MAU-${tagUp}-${todayKey.replace(/-/g, '')}-SANG`,
        mealDate: startOfWorkDate(todayKey),
        mealType: 'breakfast',
        dishName: 'Cháo yến mạch thịt bằm',
        dishCategory: 'Bữa sáng',
        sampleWeightGram: 150,
        storageTemperature: 4,
        storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
        storedAt: new Date(`${todayKey}T07:35:00+07:00`),
        storedBy: usersByKey.chef._id,
        storedByName: usersByKey.chef.profile.fullName,
        status: 'stored',
        sealCode: `NP-${tagUp}-01`,
        witnessName: usersByKey.supervisor.profile.fullName,
        servingsCount: totalServings,
        notes: 'Niêm phong tủ mát 4°C đủ 24 giờ theo QĐ 1246/BYT.'
      },
      {
        tenantId: tenant._id,
        sampleCode: `MAU-${tagUp}-${todayKey.replace(/-/g, '')}-TRUA`,
        mealDate: startOfWorkDate(todayKey),
        mealType: 'lunch',
        dishName: 'Cơm mềm cá hồi sốt cam & Canh sườn non củ quả',
        dishCategory: 'Bữa trưa bán trú',
        sampleWeightGram: 160,
        storageTemperature: 4,
        storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
        storedAt: new Date(`${todayKey}T10:50:00+07:00`),
        storedBy: usersByKey.chef._id,
        storedByName: usersByKey.chef.profile.fullName,
        status: 'stored',
        sealCode: `NP-${tagUp}-02`,
        witnessName: usersByKey.principal.profile.fullName,
        servingsCount: totalServings,
        notes: 'Mẫu lưu bữa trưa có đủ chữ ký Bếp trưởng & BGH.'
      }
    ]).catch(() => {});
  }

  if (spec.enabledModules.includes('procurement')) {
    const item = await ItemMaster.create({ tenantId: tenant._id, name: 'Máy lọc không khí HEPA & Tủ sấy inox', category: 'equipment', unit: 'piece' });
    const tagUp = spec.shortTag.toUpperCase();
    await Asset.insertMany([
      { tenantId: tenant._id, itemId: item._id, name: `Máy lọc không khí Sharp Khối Nhà trẻ (${spec.code})`, category: 'equipment', originalCost: 5200000, qrCode: `TS-${tagUp}-001`, serialNumber: `SHARP-${tagUp}-01`, status: 'active' },
      { tenantId: tenant._id, itemId: item._id, name: `Tivi tương tác 65 inch Khối Mẫu giáo (${spec.code})`, category: 'it', originalCost: 16800000, qrCode: `TS-${tagUp}-002`, serialNumber: `TV65-${tagUp}-02`, status: 'active' },
      { tenantId: tenant._id, itemId: item._id, name: `Tủ sấy khay bát tia UV Bếp bán trú (${spec.code})`, category: 'equipment', originalCost: 14500000, qrCode: `TS-${tagUp}-003`, serialNumber: `UVDRY-${tagUp}-03`, status: 'active' }
    ]).catch(() => {});

    await ProcurementRequest.create({
      tenantId: tenant._id,
      requesterId: classMetas[0].homeroom._id,
      requesterName: classMetas[0].homeroom.profile.fullName,
      requesterDepartment: 'Tổ Chuyên môn',
      category: 'toy',
      urgency: 'normal',
      reason: 'Bổ sung bộ học cụ gỗ Montessori và thảm xốp ấm cho năm học mới',
      status: 'pending',
      totalEstimatedCost: 4800000,
      items: [{ itemName: 'Bộ học cụ gỗ Montessori 120 chi tiết', quantity: 2, unit: 'bộ', estimatedPrice: 2400000, totalEstimated: 4800000 }]
    }).catch(() => {});
  }

  await InternalAnnouncement.create({
    tenantId: tenant._id,
    category: 'general',
    title: `Thông báo kế hoạch Chuyên môn & Đối soát Bán trú định kỳ - ${spec.name}`,
    message: 'Đề nghị các lớp chốt quân số điểm danh trước 08:30 sáng để bộ phận Bếp chuẩn bị suất ăn chính xác.',
    priority: 'high',
    targetRoles: ['principal', 'hr', 'accountant', 'teacher', 'chef', 'guard'],
    recipientIds: staffUserDocs.map((u) => u._id),
    requestId: `INT2Y-${spec.code}-${todayKey}`,
    createdBy: usersByKey.principal._id
  }).catch(() => {});

  await Notification.insertMany([
    {
      tenantId: tenant._id,
      recipientId: usersByKey.principal._id,
      title: 'Thực đơn tuần tới & Bảng lương tháng hiện tại đang chờ phê duyệt',
      message: 'Bếp trưởng và Kế toán đã gửi hồ sơ trình duyệt trên hệ thống.',
      type: 'system',
      link: '/payroll'
    }
  ]).catch(() => {});
}

module.exports = { seedKitchenAssetsAndNotices };
