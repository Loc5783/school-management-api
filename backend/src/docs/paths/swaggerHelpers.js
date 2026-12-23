'use strict';

/**
 * @fileoverview Bộ hàm tiện ích dùng chung để định nghĩa đặc tả OpenAPI 3.0.3 gọn sạch, đồng nhất
 * và hợp nhất sâu (deep-merge theo HTTP method) giữa các phân hệ tài liệu Swagger của Kindexa.
 */

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

/**
 * Đóng gói schema & ví dụ mẫu cho `application/json`.
 *
 * @param {Object} schema - OpenAPI Schema.
 * @param {Object} [example] - Ví dụ minh họa đơn lẻ.
 * @param {Record<string, Object>} [examples] - Nhiều kịch bản ví dụ (VD: Thẻ từ Học sinh vs Khuôn mặt Nhân sự).
 * @returns {Object}
 */
const jsonContent = (schema, example = undefined, examples = undefined) => ({
  'application/json': {
    schema,
    ...(example !== undefined ? { example } : {}),
    ...(examples !== undefined ? { examples } : {})
  }
});

/**
 * Đóng gói content-type kép cho Webhook Hikvision ISAPI (`multipart/form-data` kèm `event_log` + `application/json`).
 *
 * @param {Object} jsonSchema - Schema cho gói JSON trực tiếp.
 * @param {Record<string, Object>} jsonExamples - Các kịch bản JSON mẫu.
 * @returns {Object}
 */
const hikvisionWebhookContent = (jsonSchema, jsonExamples) => ({
  'application/json': {
    schema: jsonSchema,
    examples: jsonExamples
  },
  'multipart/form-data': {
    schema: {
      type: 'object',
      required: ['event_log'],
      properties: {
        event_log: {
          type: 'string',
          description:
            'Chuỗi JSON `AccessControllerEvent` do đầu đọc Hikvision ISAPI bắn tự động qua HTTP Listening (chứa `majorEventType: 5`, `subEventType: 1` cho Thẻ từ RFID Học sinh hoặc `75` cho Khuôn mặt Nhân sự, `cardNo`, `employeeNoString`, `serialNo`, `dateTime`).'
        },
        Picture: {
          type: 'string',
          format: 'binary',
          description: 'Ảnh chụp sự kiện tùy chọn từ camera thiết bị (hệ thống tự lọc sự kiện hợp lệ, không lưu khuôn mặt trẻ mầm non).'
        }
      }
    }
  }
});

/**
 * Phản hồi tệp Excel `.xlsx` tải xuống.
 *
 * @param {string} description - Mô tả tệp Excel.
 * @returns {Object}
 */
const excelDownloadResponse = (description) => ({
  description,
  content: {
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
      schema: { type: 'string', format: 'binary' }
    }
  }
});

const standardErrorResponses = {
  400: { description: 'Tham số đầu vào không hợp lệ', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
  401: { description: 'Chưa xác thực hoặc Token/Khóa bí mật không hợp lệ', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
  403: { description: 'Không đủ quyền vai trò, khác trường (Tenant) hoặc ngoài phạm vi Phân hiệu', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
  404: { description: 'Không tìm thấy bản ghi trong phạm vi trường hiện tại', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
  409: { description: 'Xung đột dữ liệu, trùng mã định danh hoặc kỳ kế toán/sổ bếp đã khóa', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
  422: { description: 'Vi phạm quy tắc nghiệp vụ mầm non', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) }
};

/**
 * Khai báo tham số trên đường dẫn (`in: 'path'`).
 *
 * @param {string} name - Tên biến path.
 * @param {string} description - Mô tả tiếng Việt.
 * @param {string} [example] - Giá trị mẫu.
 * @returns {Object}
 */
const pathParam = (name, description, example = '674580a1b2c3d4e5f6000010') => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', example }
});

/**
 * Khai báo tham số truy vấn (`in: 'query'`).
 *
 * @param {string} name - Tên query param.
 * @param {string} description - Mô tả tiếng Việt.
 * @param {string} [type='string'] - Kiểu dữ liệu.
 * @param {*} [example] - Giá trị mẫu.
 * @returns {Object}
 */
const queryParam = (name, description, type = 'string', example = undefined) => ({
  name,
  in: 'query',
  required: false,
  description,
  schema: { type, ...(example !== undefined ? { example } : {}) }
});

const paginationQueryParams = [
  queryParam('page', 'Số trang (bắt đầu từ 1)', 'integer', 1),
  queryParam('limit', 'Số bản ghi mỗi trang (tối đa 100)', 'integer', 20)
];

/**
 * Tạo nhanh một đặc tả OpenAPI Operation chuẩn mực, kèm mã lỗi chuẩn `400/401/403/404/409`.
 *
 * @param {Object} cfg - Cấu hình endpoint.
 * @returns {Object}
 */
const op = ({
  tag,
  summary,
  description,
  params,
  bodySchema,
  bodyExample,
  bodyRequired = true,
  customContent,
  resStatus = 200,
  resDesc = 'Thao tác thành công',
  resSchema,
  resExample,
  security,
  deprecated = false,
  excelDesc
}) => ({
  tags: [tag],
  summary,
  ...(description ? { description } : {}),
  ...(deprecated ? { deprecated: true } : {}),
  ...(security !== undefined ? { security } : {}),
  ...(params?.length ? { parameters: params } : {}),
  ...((bodySchema || customContent)
    ? {
        requestBody: {
          required: bodyRequired,
          content: customContent || jsonContent(bodySchema, bodyExample)
        }
      }
    : {}),
  responses: {
    [resStatus]: excelDesc
      ? excelDownloadResponse(excelDesc)
      : {
          description: resDesc,
          content: jsonContent(resSchema || { $ref: '#/components/schemas/ApiSuccessAny' }, resExample)
        },
    400: standardErrorResponses[400],
    401: standardErrorResponses[401],
    403: standardErrorResponses[403],
    404: standardErrorResponses[404],
    409: standardErrorResponses[409]
  }
});

/**
 * Hợp nhất sâu nhiều bản đồ `paths` OpenAPI theo từng đường dẫn và HTTP method,
 * đảm bảo bổ sung method mới hoặc ghi đè chính xác 1 method mà không làm mất method anh em cùng đường dẫn.
 *
 * @param {...Record<string, Object>} pathMaps - Danh sách các đối tượng `paths`.
 * @returns {Record<string, Object>}
 */
const mergeOpenApiPaths = (...pathMaps) => {
  const merged = {};
  for (const map of pathMaps) {
    if (!map || typeof map !== 'object') continue;
    for (const [routePath, pathItem] of Object.entries(map)) {
      if (!pathItem || typeof pathItem !== 'object') continue;
      if (!merged[routePath]) {
        merged[routePath] = {};
      }
      for (const [key, val] of Object.entries(pathItem)) {
        const lower = key.toLowerCase();
        if (HTTP_METHODS.has(lower)) {
          merged[routePath][lower] = val;
        } else {
          merged[routePath][key] = val;
        }
      }
    }
  }
  return merged;
};

module.exports = {
  HTTP_METHODS,
  jsonContent,
  hikvisionWebhookContent,
  excelDownloadResponse,
  standardErrorResponses,
  pathParam,
  queryParam,
  paginationQueryParams,
  op,
  mergeOpenApiPaths
};
