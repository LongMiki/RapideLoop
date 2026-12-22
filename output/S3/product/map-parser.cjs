'use strict';

// Fixed sample adapter. It is intentionally replaceable by a real plan parser:
// the server only depends on analyze() returning ok / recognition_failed / points_missing.
const SAMPLES = [
  {
    id: 'normal-png',
    label: '正常 PNG',
    hint: '识别连廊结构与 2 个梯门点位',
    fileName: '12-3F-normal.png',
    mimeType: 'image/png',
    url: '/output/S3/product/samples/12-3F-normal.png'
  },
  {
    id: 'normal-pdf',
    label: '正常 PDF',
    hint: '校验 PDF，复用固定样例解析结果',
    fileName: '12-3F-normal.pdf',
    mimeType: 'application/pdf',
    url: '/output/S3/product/samples/12-3F-normal.pdf'
  },
  {
    id: 'recognition-failed',
    label: '识别失败',
    hint: '上传成功但结构识别失败，保留校对入口',
    fileName: '12-3F-recognition-failed.png',
    mimeType: 'image/png',
    url: '/output/S3/product/samples/12-3F-recognition-failed.png'
  },
  {
    id: 'points-missing',
    label: '点位缺失',
    hint: '识别结构但缺失梯门点位，需人工标记',
    fileName: '12-3F-missing-points.png',
    mimeType: 'image/png',
    url: '/output/S3/product/samples/12-3F-missing-points.png'
  },
  {
    id: 'unsupported',
    label: '不支持文件',
    hint: '非 PDF/PNG，校验阶段直接拦截',
    fileName: '12-3F-unsupported.txt',
    mimeType: 'text/plain',
    url: '/output/S3/product/samples/12-3F-unsupported.txt'
  }
];

const COORDINATES = {
  type: 'normalized',
  origin: 'top-left',
  width: 1600,
  height: 900,
  format: 'u,v in [0,1]'
};

const SHAPES = [
  {
    id: 'corridor',
    label: '公共连廊',
    kind: 'passage',
    points: [[0.09375, 0.3889], [0.90625, 0.3889], [0.90625, 0.5944], [0.09375, 0.5944]]
  },
  {
    id: 'elevator-hall',
    label: '3F 候梯厅',
    kind: 'hall',
    points: [[0.28, 0.34], [0.72, 0.34], [0.72, 0.58], [0.28, 0.58]]
  }
];

const DOORS = [
  { id: 'door-a', label: '梯门 A', u: 0.35, v: 0.4778, deviceId: null },
  { id: 'door-b', label: '梯门 B', u: 0.65, v: 0.4778, deviceId: null }
];

const PDF_PREVIEWS = {
  '12-3f-normal.pdf': '/output/S3/product/samples/12-3F-normal.png',
  '12-3f-missing-points.pdf': '/output/S3/product/samples/12-3F-missing-points.png'
};

function previewFor(fileName, uploadPreview) {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.pdf')) return PDF_PREVIEWS[lower] || null;
  return uploadPreview || null;
}

function analysis(previewUrl, withPoints) {
  return {
    parser: 'fixed-sample-v1',
    coordinateSystem: { ...COORDINATES },
    shapes: SHAPES.map(shape => ({ ...shape, points: shape.points.map(point => point.slice()) })),
    points: withPoints ? DOORS.map(door => ({ ...door })) : [],
    previewUrl
  };
}

function createFixedSampleParser() {
  return {
    id: 'fixed-sample-v1',
    samples: SAMPLES.map(sample => ({ ...sample })),
    async analyze(file) {
      const name = String(file.fileName || '').toLowerCase();
      const uploadPreview = file.uploadPreview || null;
      if (name.includes('recognition-failed')) {
        return {
          status: 'recognition_failed',
          message: '未能识别楼层结构与连廊，已保留上传图档。',
          previewUrl: previewFor(name, uploadPreview),
          coordinateSystem: { ...COORDINATES }
        };
      }
      if (name.includes('missing-points')) {
        const result = analysis(previewFor(name, uploadPreview), false);
        return {
          status: 'points_missing',
          message: '已识别结构，但未找到梯门点位。',
          previewUrl: result.previewUrl,
          analysis: result
        };
      }
      if (name.includes('normal')) {
        const result = analysis(previewFor(name, uploadPreview), true);
        return { status: 'ok', message: '结构分析完成。', previewUrl: result.previewUrl, analysis: result };
      }
      return {
        status: 'recognition_failed',
        message: '当前固定样例解析器未识别该图档；请使用固定样例或改用手工校对。',
        previewUrl: previewFor(name, uploadPreview),
        coordinateSystem: { ...COORDINATES }
      };
    }
  };
}

module.exports = { createFixedSampleParser, SAMPLES };
