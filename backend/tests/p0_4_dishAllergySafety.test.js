'use strict';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Tenant = require('../src/models/zone1_system/Tenant');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const Dish = require('../src/models/zone5_nutrition/Dish');
const { VIETNAM_PRESCHOOL_DISHES } = require('../src/constants/vietnamPreschoolDishCatalog');
const { VIETNAM_STANDARD_INGREDIENTS } = require('../src/constants/vietnamFoodCompositionCatalog');
const { checkAllergyAndDiseaseConflicts } = require('../src/services/nutritionService');
const { generateSmartWeeklyMenu } = require('../src/services/pediatricNutritionScienceService');
const {
  describeDishAllergyBadges,
  evaluateDishConflictForStudent,
  extractDishAllergenCodes
} = require('../src/utils/allergenFormatter');
const { runCatalogDishIngredientAudit } = require('../src/scripts/auditCatalogDishIngredients');

describe('[P0-4] Dish Allergy Badges, Absolute Claim Removal & Replacement Tray Blocking', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  afterEach(async () => {
    await Promise.all([
      Student.deleteMany({}),
      Classroom.deleteMany({}),
      Dish.deleteMany({}),
      Tenant.deleteMany({})
    ]);
  });

  test('1. HN_PS_02 renders explicit "Thay thế cho: sữa bò" and "Chứa: hạt cây" instead of generic "Khay Dị ứng"', () => {
    const hnPs02 = VIETNAM_PRESCHOOL_DISHES.find((d) => d.code === 'HN_PS_02');
    expect(hnPs02).toBeDefined();

    const badges = describeDishAllergyBadges({
      ...hnPs02,
      allergens: ['tree_nut']
    });
    expect(badges.replacesBadgeText).toBe('Thay thế cho: sữa bò');
    expect(badges.containsBadgeText).toBe('Chứa: hạt cây');
    expect(badges.replacesCodes).not.toContain('tree_nut');
  });

  test('2. Catalog dishes and standard ingredients contain zero absolute allergy safety claims', () => {
    const forbiddenClaimRegex =
      /an toàn 100%|An toàn đa dị ứng|Khay An toàn Dị ứng|thay thế an toàn|lành tính tuyệt đối|an toàn (?:cho )?mọi cơ địa dị ứng/i;

    const violatingDishes = VIETNAM_PRESCHOOL_DISHES.filter((d) =>
      forbiddenClaimRegex.test(`${d.name} || ${d.nutritionQualityNote || ''}`)
    );
    expect(violatingDishes).toEqual([]);

    const violatingIngredients = VIETNAM_STANDARD_INGREDIENTS.filter((ing) =>
      forbiddenClaimRegex.test(`${ing.name} || ${ing.vnFoodGroupLabel || ''}`)
    );
    expect(violatingIngredients).toEqual([]);
  });

  test('3. Negated phrases like "(Không sữa bò)" or "(Thay thế sữa bò)" are not misclassified as contained allergens', () => {
    const hnPs28 = VIETNAM_PRESCHOOL_DISHES.find((d) => d.code === 'HN_PS_28');
    const codes = extractDishAllergenCodes({
      ...hnPs28,
      allergens: [],
      ingredients: [{ ingredientName: 'Sữa đậu xanh lá dứa ít đường (Thay thế sữa bò)', allergens: [] }]
    });
    expect(codes).not.toContain('milk');
  });

  test('4. Replacement tray assignment strictly blocks isAllergyAlternative dish containing child allergen (tree_nut or red bean)', async () => {
    const tenant = await Tenant.create({ name: 'Trường Mầm non P0-4', code: 'P04SCH', status: 'active' });
    const classroom = await Classroom.create({
      tenantId: tenant._id,
      name: 'Lớp Mẫu Giáo A1',
      academicYear: '2026-2027',
      ageGroup: '4-5',
      status: 'active'
    });

    const cowMilkDish = await Dish.create({
      tenantId: null,
      isSystemTemplate: true,
      code: 'HN_PS_01',
      name: 'Sữa tươi tiệt trùng ít đường (150ml)',
      category: 'beverage',
      allergens: ['milk'],
      status: 'active'
    });

    const nutMilkReplacement = await Dish.create({
      tenantId: null,
      isSystemTemplate: true,
      code: 'HN_PS_02',
      name: 'Sữa hạt óc chó hạnh nhân đậu đỏ',
      category: 'beverage',
      isAllergyAlternative: true,
      allergens: ['tree_nut'],
      status: 'active'
    });

    const dualAllergyChild = await Student.create({
      tenantId: tenant._id,
      classroomId: classroom._id,
      studentCode: '26270901',
      fullName: 'Bé Dị Ứng Sữa Và Hạt Cây',
      birthDate: new Date('2022-04-10'),
      gender: 'female',
      status: 'enrolled',
      allergies: [
        { allergen: 'Sữa bò', severity: 'severe' },
        { allergen: 'Hạt óc chó', severity: 'severe' }
      ]
    });

    const redBeanChild = await Student.create({
      tenantId: tenant._id,
      classroomId: classroom._id,
      studentCode: '26270902',
      fullName: 'Bé Dị Ứng Sữa Và Đậu Đỏ',
      birthDate: new Date('2022-06-15'),
      gender: 'male',
      status: 'enrolled',
      allergies: [
        { allergen: 'Sữa bò', severity: 'moderate' },
        { allergen: 'Đậu đỏ', severity: 'moderate' }
      ]
    });

    // Kiểm tra trực tiếp hàm dùng chung
    expect(evaluateDishConflictForStudent(nutMilkReplacement, dualAllergyChild).hasConflict).toBe(true);
    expect(evaluateDishConflictForStudent(nutMilkReplacement, redBeanChild).hasConflict).toBe(true);

    // Kiểm tra luồng xếp khay thực đơn tuần chặn HN_PS_02 cho cả 2 trẻ dù món có cờ isAllergyAlternative
    const conflicts = await checkAllergyAndDiseaseConflicts(
      [classroom._id],
      [
        {
          dayOfWeek: 'monday',
          morningSnack: { items: [{ dishId: cowMilkDish._id, dishName: cowMilkDish.name }] }
        }
      ],
      tenant._id,
      [
        {
          dishId: cowMilkDish._id,
          allergen: 'milk',
          replacementDishId: nutMilkReplacement._id,
          replacementDishName: nutMilkReplacement.name
        }
      ]
    );

    const dualChildConflict = conflicts.find((c) => String(c.studentId) === String(dualAllergyChild._id));
    expect(dualChildConflict).toBeDefined();
    expect(dualChildConflict.resolved).toBe(false);
    expect(dualChildConflict.replacementSelectionState).toBe('rejected');
    expect(dualChildConflict.replacementSafetyIssue).toMatch(/chứa dị nguyên/i);

    const redBeanConflict = conflicts.find((c) => String(c.studentId) === String(redBeanChild._id));
    expect(redBeanConflict).toBeDefined();
    expect(redBeanConflict.resolved).toBe(false);
    expect(redBeanConflict.replacementSelectionState).toBe('rejected');
  });

  test('5. Auto menu generator never suggests HN_PS_02 when school has both milk and tree_nut allergies', () => {
    const sampleDishes = [
      { _id: 'd_milk', name: 'Sữa tươi tiệt trùng', category: 'beverage', calories: 110, allergens: ['milk'], status: 'active' },
      { _id: 'd_nut', name: 'Sữa hạt óc chó hạnh nhân đậu đỏ', category: 'beverage', calories: 105, allergens: ['tree_nut'], isAllergyAlternative: true, status: 'active' },
      { _id: 'd_rice_milk', name: 'Sữa gạo lứt hạt sen ấm', category: 'beverage', calories: 95, allergens: [], isAllergyAlternative: true, status: 'active' },
      { _id: 'd_bf', name: 'Cháo gà ta hạt sen', category: 'main_course', calories: 220, allergens: [], status: 'active' },
      { _id: 'd_main', name: 'Cơm mềm & Thịt heo hầm củ quả', category: 'main_course', calories: 310, allergens: [], status: 'active' },
      { _id: 'd_soup', name: 'Canh rau ngót thịt băm', category: 'soup', calories: 65, allergens: [], status: 'active' },
      { _id: 'd_snack', name: 'Khoai lang Nhật hấp mềm', category: 'snack', calories: 120, allergens: [], isAllergyAlternative: true, status: 'active' }
    ];

    const result = generateSmartWeeklyMenu({
      dishes: sampleDishes,
      targetAgeGroup: 'preschool',
      schoolAllergies: ['milk', 'tree_nut'],
      seed: 42
    });

    for (const sub of result.suggestedSubstitutions || []) {
      expect(sub.replacementDishId).not.toBe('d_nut');
      expect(sub.replacementDishName).not.toMatch(/óc chó/i);
    }
  });

  test('6. Read-only 220-dish audit reports HN_PS_02 missing red bean without mutating catalog', () => {
    const audit = runCatalogDishIngredientAudit();
    expect(audit.totalDishes).toBe(220);
    expect(audit.mismatchCount).toBeGreaterThan(0);
    const hnPs02Entry = audit.mismatches.find((m) => m.code === 'HN_PS_02');
    expect(hnPs02Entry).toBeDefined();
    expect(hnPs02Entry.discrepancies).toContain('đậu đỏ');
  });
});
