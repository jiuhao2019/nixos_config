/**
 * @file checksum.js
 * @description 串口调试助手 —— 校验算法模块（CRC16 / CRC8 / SUM8 / XOR / LRC）。
 *
 * 设计要点：
 *  1. UMD 风格：既挂 window.SerialChecksum（浏览器 file:// 直开），也支持 module.exports（Node 单测）。
 *  2. 纯同步、零依赖、无副作用，可在 Node / 浏览器 / WebWorker 中运行。
 *  3. 统一 API：
 *       - compute(bytes, algorithm)        返回「高字节在前」的规范校验字节序列
 *       - computeValue(bytes, algorithm)   返回数值形式的校验值（如 0x0A84）
 *       - append(bytes, algorithm, endian) 返回「原始数据 + 校验字节」的完整帧
 *       - verify(frame, algorithm, endian) 对收到的一帧做校验比对
 *
 * 字节序约定（endian）：
 *      'little' —— 低字节在前（小端），MODBUS RTU 默认，如校验值 0x0A84 → 84 0A
 *      'big'    —— 高字节在前（大端），如校验值 0x0A84 → 0A 84
 *
 * 算法参数遵循 Rocksoft / CRC Catalogue（rev 7）命名：
 *      width / poly / init / refin / refout / xorout / check
 *
 * @license MIT
 */
(function (root, factory) {
  'use strict';

  var api = factory();

  if (typeof module === 'object' && module !== null && typeof module.exports === 'object') {
    // Node / CommonJS
    module.exports = api;
  } else {
    // Browser
    root.SerialChecksum = api;
  }
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function factory() {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 字节序常量
   * ------------------------------------------------------------------ */

  /** 低字节在前（小端）。 */
  var LITTLE_ENDIAN = 'little';
  /** 高字节在前（大端）。 */
  var BIG_ENDIAN = 'big';

  /* ------------------------------------------------------------------ *
   * 位反射工具
   * ------------------------------------------------------------------ */

  /**
   * 按位反转一个 width 位宽的整数的位序。
   * 例：reflect(0x31, 8) === 0x8C
   * @param {number} value 待反射的无符号整数。
   * @param {number} width 位宽（8 或 16）。
   * @return {number} 反射后的无符号整数。
   */
  function reflect(value, width) {
    var result = 0;
    var i = 0;
    for (i = 0; i < width; i++) {
      if ((value >> i) & 1) {
        result |= 1 << (width - 1 - i);
      }
    }
    return result >>> 0;
  }

  /* ------------------------------------------------------------------ *
   * 算法规格表
   *
   * check 字段为标准测试向量：对 ASCII 字符串 "123456789"（字节 0x31..0x39）
   * 计算得到的校验值，或对应特殊输入的校验值（见 checkInput）。
   * ------------------------------------------------------------------ */

  var ALGORITHMS = {
    'none': {
      id: 'none',
      label: 'none（不追加校验）',
      size: 0,
      defaultEndian: BIG_ENDIAN,
      kind: 'none'
    },
    'crc16-modbus': {
      id: 'crc16-modbus',
      label: 'CRC16-MODBUS',
      size: 2,
      defaultEndian: LITTLE_ENDIAN,
      kind: 'crc',
      width: 16,
      // 注意：此处填写「正常形式」多项式 0x8005；反射实现内部会自行反射为 0xA001。
      poly: 0x8005,
      init: 0xFFFF,
      refin: true,
      refout: true,
      xorout: 0x0000,
      check: 0x0A84,  // 输入 01 03 00 00 00 01
      checkInput: [0x01, 0x03, 0x00, 0x00, 0x00, 0x01]
    },
    'crc16-ccitt-false': {
      id: 'crc16-ccitt-false',
      label: 'CRC16-CCITT-FALSE',
      size: 2,
      defaultEndian: BIG_ENDIAN,
      kind: 'crc',
      width: 16,
      poly: 0x1021,
      init: 0xFFFF,
      refin: false,
      refout: false,
      xorout: 0x0000,
      check: 0x29B1,  // 输入 "123456789"
      checkInput: '123456789'
    },
    'crc16-xmodem': {
      id: 'crc16-xmodem',
      label: 'CRC16-XMODEM',
      size: 2,
      defaultEndian: BIG_ENDIAN,
      kind: 'crc',
      width: 16,
      poly: 0x1021,
      init: 0x0000,
      refin: false,
      refout: false,
      xorout: 0x0000,
      check: 0x31C3,  // 输入 "123456789"
      checkInput: '123456789'
    },
    'crc8': {
      id: 'crc8',
      label: 'CRC8 (poly 0x07)',
      size: 1,
      defaultEndian: BIG_ENDIAN,
      kind: 'crc',
      width: 8,
      poly: 0x07,
      init: 0x00,
      refin: false,
      refout: false,
      xorout: 0x00,
      check: 0xF4,    // 输入 "123456789"
      checkInput: '123456789'
    },
    'crc8-maxim': {
      id: 'crc8-maxim',
      label: 'CRC8-MAXIM (Dallas)',
      size: 1,
      defaultEndian: BIG_ENDIAN,
      kind: 'crc',
      width: 8,
      poly: 0x31,     // 反射形式等价 0x8C
      init: 0x00,
      refin: true,
      refout: true,
      xorout: 0x00,
      check: 0xA1,    // 输入 "123456789"
      checkInput: '123456789'
    },
    'sum8': {
      id: 'sum8',
      label: 'SUM8（累加和）',
      size: 1,
      defaultEndian: BIG_ENDIAN,
      kind: 'sum8'
    },
    'xor': {
      id: 'xor',
      label: 'XOR（异或校验）',
      size: 1,
      defaultEndian: BIG_ENDIAN,
      kind: 'xor'
    },
    'lrc': {
      id: 'lrc',
      label: 'LRC（纵向冗余校验）',
      size: 1,
      defaultEndian: BIG_ENDIAN,
      kind: 'lrc'
    }
  };

  /** 下拉框展示顺序。 */
  var ALGORITHM_ORDER = [
    'none',
    'crc16-modbus',
    'crc16-ccitt-false',
    'crc16-xmodem',
    'crc8',
    'crc8-maxim',
    'sum8',
    'xor',
    'lrc'
  ];

  /* ------------------------------------------------------------------ *
   * 输入归一化
   * ------------------------------------------------------------------ */

  /**
   * 把各种输入统一成 Uint8Array。
   * 支持：Uint8Array / Array<number> / Buffer / ASCII 字符串 / 十六进制字符串（自动判定）。
   * @param {Uint8Array|Array<number>|string} input 输入数据。
   * @return {Uint8Array} 归一化后的字节数组；非法输入返回空数组。
   */
  function toBytes(input) {
    if (input === null || input === undefined) {
      return new Uint8Array(0);
    }
    if (input instanceof Uint8Array) {
      return input;
    }
    if (Array.isArray(input)) {
      return new Uint8Array(input.map(function (n) { return Number(n) & 0xFF; }));
    }
    if (typeof input === 'string') {
      return asciiToBytes(input);
    }
    if (typeof input.length === 'number') {
      // 类数组（Node Buffer 等）
      return new Uint8Array(Array.prototype.slice.call(input, 0));
    }
    return new Uint8Array(0);
  }

  /**
   * ASCII / UTF-8 字符串转字节数组。
   * @param {string} text 输入文本。
   * @return {Uint8Array} 字节数组。
   */
  function asciiToBytes(text) {
    if (typeof text !== 'string') {
      return new Uint8Array(0);
    }
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(text);
    }
    // 兜底：仅处理 Latin-1
    var out = new Uint8Array(text.length);
    var i = 0;
    for (i = 0; i < text.length; i++) {
      out[i] = text.charCodeAt(i) & 0xFF;
    }
    return out;
  }

  /**
   * 容错解析十六进制字符串。
   * 允许：空格 / 逗号 / 分号 / 连字符 / 0x 前缀 / 换行 分隔，忽略所有非十六进制字符。
   * @param {string} text 形如 "01 03 00 00 00 01"、"0x01,0x03" 的文本。
   * @return {{bytes: Uint8Array, error: string|null, oddLength: boolean}}
   *         bytes 解析结果；error 为错误描述（无错为 null）；oddLength 表示是否出现奇数个半字节。
   */
  function parseHex(text) {
    var bytes = new Uint8Array(0);
    var error = null;
    var oddLength = false;

    if (typeof text !== 'string') {
      return { bytes: bytes, error: '输入不是字符串', oddLength: false };
    }

    // 去掉 0x / 0X 前缀，再剔除所有分隔符与空白
    var cleaned = text.replace(/0[xX]/g, '')
                      .replace(/[\s,;:\-\|\r\n\t]/g, '');
    if (cleaned.length === 0) {
      return { bytes: bytes, error: null, oddLength: false };
    }
    if (!/^[0-9a-fA-F]+$/.test(cleaned)) {
      error = '包含非法十六进制字符：' + (cleaned.match(/[^0-9a-fA-F]+/g) || []).join('');
      // 仍然尽力解析合法部分
      cleaned = cleaned.replace(/[^0-9a-fA-F]/g, '');
    }
    if (cleaned.length % 2 !== 0) {
      oddLength = true;
      cleaned = cleaned.slice(0, cleaned.length - 1); // 丢弃最后一个孤立半字节
    }
    var out = new Uint8Array(cleaned.length / 2);
    var i = 0;
    for (i = 0; i < out.length; i++) {
      out[i] = parseInt(cleaned.substr(i * 2, 2), 16) & 0xFF;
    }
    return { bytes: out, error: error, oddLength: oddLength };
  }

  /**
   * 字节数组转十六进制字符串。
   * @param {Uint8Array|Array<number>} bytes 字节数组。
   * @param {string} [separator=' '] 分隔符。
   * @param {boolean} [upperCase=true] 是否大写输出。
   * @return {string} 十六进制字符串，如 "01 03 84 0A"。
   */
  function bytesToHex(bytes, separator, upperCase) {
    var sep = typeof separator === 'string' ? separator : ' ';
    var upper = upperCase === undefined ? true : !!upperCase;
    if (!bytes || typeof bytes.length !== 'number') {
      return '';
    }
    var parts = [];
    var i = 0;
    for (i = 0; i < bytes.length; i++) {
      var hex = (bytes[i] & 0xFF).toString(16);
      if (hex.length < 2) {
        hex = '0' + hex;
      }
      parts.push(upper ? hex.toUpperCase() : hex);
    }
    return parts.join(sep);
  }

  /**
   * 字节数组按 Latin-1 解码为字符串（不丢字节，1 字节 = 1 字符）。
   * @param {Uint8Array|Array<number>} bytes 字节数组。
   * @return {string} 解码后的字符串。
   */
  function bytesToAscii(bytes) {
    if (!bytes || typeof bytes.length !== 'number') {
      return '';
    }
    var out = '';
    var i = 0;
    for (i = 0; i < bytes.length; i++) {
      out += String.fromCharCode(bytes[i] & 0xFF);
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 核心算法
   * ------------------------------------------------------------------ */

  /**
   * 通用 CRC 计算（位运算版，逐字节逐位）。
   *
   * 实现约定（关键点，避免常见错误）：
   *  - refin === true  时采用「右移 + 反射多项式」实现，此时寄存器内已经是反射形态，
   *    因此只有当 refout === false 时才需要再做一次整体反射。
   *  - refin === false 时采用「左移 + 原始多项式」实现，此时只有当 refout === true
   *    时才需要整体反射。
   *
   * @param {Uint8Array} data 输入数据。
   * @param {Object} spec 算法规格 {width, poly, init, refin, refout, xorout}。
   * @return {number} 校验值（无符号整数，未做字节序展开）。
   */
  function crcGeneric(data, spec) {
    var width = spec.width;                       // 8 或 16
    var mask = width === 8 ? 0xFF : 0xFFFF;       // 寄存器掩码
    var topBit = width === 8 ? 0x80 : 0x8000;     // 最高位
    var poly = spec.poly & mask;
    var crc = 0;
    var i = 0;
    var bit = 0;

    if (spec.refin) {
      // 反射实现：使用反射后的多项式，右移
      var rpoly = reflect(poly, width);
      crc = reflect(spec.init & mask, width);
      for (i = 0; i < data.length; i++) {
        crc ^= (data[i] & 0xFF);
        for (bit = 0; bit < 8; bit++) {
          if (crc & 1) {
            crc = ((crc >>> 1) ^ rpoly) & mask;
          } else {
            crc = (crc >>> 1) & mask;
          }
        }
      }
      if (!spec.refout) {
        crc = reflect(crc, width);
      }
    } else {
      // 非反射实现：使用原始多项式，左移
      crc = spec.init & mask;
      var shift = width - 8;
      for (i = 0; i < data.length; i++) {
        crc ^= ((data[i] & 0xFF) << shift) & mask;
        for (bit = 0; bit < 8; bit++) {
          if (crc & topBit) {
            crc = ((crc << 1) ^ poly) & mask;
          } else {
            crc = (crc << 1) & mask;
          }
        }
      }
      if (spec.refout) {
        crc = reflect(crc, width);
      }
    }
    return (crc ^ (spec.xorout & mask)) & mask;
  }

  /**
   * SUM8：所有字节求和后取低 8 位。
   * @param {Uint8Array} data 输入数据。
   * @return {number} 校验值。
   */
  function sum8(data) {
    var sum = 0;
    var i = 0;
    for (i = 0; i < data.length; i++) {
      sum = (sum + (data[i] & 0xFF)) & 0xFF;
    }
    return sum & 0xFF;
  }

  /**
   * XOR：所有字节逐位异或。
   * @param {Uint8Array} data 输入数据。
   * @return {number} 校验值。
   */
  function xor8(data) {
    var value = 0;
    var i = 0;
    for (i = 0; i < data.length; i++) {
      value ^= (data[i] & 0xFF);
    }
    return value & 0xFF;
  }

  /**
   * LRC：纵向冗余校验，等价于 (-(sum & 0xFF)) & 0xFF（二进制补码）。
   * @param {Uint8Array} data 输入数据。
   * @return {number} 校验值。
   */
  function lrc(data) {
    var sum = 0;
    var i = 0;
    for (i = 0; i < data.length; i++) {
      sum = (sum + (data[i] & 0xFF)) & 0xFF;
    }
    return ((0x100 - sum) & 0xFF);
  }

  /**
   * 获取算法规格，未知算法抛错。
   * @param {string} algorithm 算法 id。
   * @return {Object} 算法规格对象。
   */
  function getSpec(algorithm) {
    var id = (algorithm === undefined || algorithm === null || algorithm === '') ? 'none' : String(algorithm);
    var spec = Object.prototype.hasOwnProperty.call(ALGORITHMS, id) ? ALGORITHMS[id] : null;
    if (spec === null) {
      throw new Error('未知的校验算法：' + id + '，可选值：' + ALGORITHM_ORDER.join(', '));
    }
    return spec;
  }

  /**
   * 计算校验值（数值形式）。
   * @param {Uint8Array|Array<number>|string} data 原始数据。
   * @param {string} algorithm 算法 id。
   * @return {number} 校验值，如 0x0A84；'none' 返回 0。
   */
  function computeValue(data, algorithm) {
    var spec = getSpec(algorithm);
    var bytes = toBytes(data);
    switch (spec.kind) {
      case 'crc':
        return crcGeneric(bytes, spec);
      case 'sum8':
        return sum8(bytes);
      case 'xor':
        return xor8(bytes);
      case 'lrc':
        return lrc(bytes);
      case 'none':
      default:
        return 0;
    }
  }

  /**
   * 计算校验字节序列（**高字节在前** 的规范顺序）。
   * 若需要「低字节在前」，请使用 orderBytes() 或直接调用 append()。
   * @param {Uint8Array|Array<number>|string} data 原始数据。
   * @param {string} algorithm 算法 id。
   * @return {Uint8Array} 校验字节序列（'none' 时长度为 0）。
   */
  function compute(data, algorithm) {
    var spec = getSpec(algorithm);
    if (spec.size === 0) {
      return new Uint8Array(0);
    }
    var value = computeValue(data, algorithm);
    var out = new Uint8Array(spec.size);
    var i = 0;
    // 高字节在前：从最后一个字节往前填
    for (i = 0; i < spec.size; i++) {
      out[spec.size - 1 - i] = (value >>> (8 * i)) & 0xFF;
    }
    return out;
  }

  /**
   * 按字节序重排校验字节。
   * @param {Uint8Array} checksumBytes compute() 返回的「高字节在前」序列。
   * @param {string} endian 'little'（低字节在前）或 'big'（高字节在前）。
   * @return {Uint8Array} 重排后的字节序列。
   */
  function orderBytes(checksumBytes, endian) {
    var src = checksumBytes || new Uint8Array(0);
    if (src.length <= 1) {
      return new Uint8Array(src);
    }
    var out = new Uint8Array(src.length);
    var i = 0;
    if (endian === LITTLE_ENDIAN) {
      for (i = 0; i < src.length; i++) {
        out[i] = src[src.length - 1 - i];
      }
    } else {
      for (i = 0; i < src.length; i++) {
        out[i] = src[i];
      }
    }
    return out;
  }

  /**
   * 解析字节序参数，缺省时回落到算法默认字节序。
   * @param {string} [endian] 用户指定字节序。
   * @param {Object} spec 算法规格。
   * @return {string} 'little' 或 'big'。
   */
  function resolveEndian(endian, spec) {
    if (endian === LITTLE_ENDIAN || endian === BIG_ENDIAN) {
      return endian;
    }
    return spec.defaultEndian || BIG_ENDIAN;
  }

  /**
   * 生成完整帧：原始数据 + 按字节序追加的校验字节。
   * @param {Uint8Array|Array<number>|string} data 原始数据。
   * @param {string} algorithm 算法 id。
   * @param {string} [endian] 字节序，缺省用算法默认值（MODBUS 为 little）。
   * @return {Uint8Array} 完整帧；algorithm 为 'none' 时等同于原始数据。
   */
  function append(data, algorithm, endian) {
    var spec = getSpec(algorithm);
    var bytes = toBytes(data);
    if (spec.size === 0) {
      return new Uint8Array(bytes);
    }
    var cs = orderBytes(compute(bytes, algorithm), resolveEndian(endian, spec));
    var out = new Uint8Array(bytes.length + cs.length);
    out.set(bytes, 0);
    out.set(cs, bytes.length);
    return out;
  }

  /**
   * 校验一帧接收数据。
   *
   * @param {Uint8Array|Array<number>|string} frame 完整帧（数据 + 尾部校验字节）。
   * @param {string} algorithm 算法 id。
   * @param {string} [endian] 字节序，缺省用算法默认值。
   * @return {{
   *   ok: boolean,
   *   valid: boolean,
   *   algorithm: string,
   *   endian: string,
   *   payload: Uint8Array,
   *   expected: Uint8Array,
   *   actual: Uint8Array,
   *   expectedHex: string,
   *   actualHex: string,
   *   reason: string
   * }} 校验结果；reason 为 'OK' 或失败原因。
   */
  function verify(frame, algorithm, endian) {
    var spec = getSpec(algorithm);
    var all = toBytes(frame);
    var e = resolveEndian(endian, spec);

    var result = {
      ok: true,
      valid: false,
      algorithm: spec.id,
      endian: e,
      payload: new Uint8Array(0),
      expected: new Uint8Array(0),
      actual: new Uint8Array(0),
      expectedHex: '',
      actualHex: '',
      reason: 'OK'
    };

    if (spec.size === 0) {
      result.payload = all;
      result.reason = '当前算法为 none，未执行校验';
      return result;
    }
    if (all.length < spec.size) {
      result.ok = false;
      result.reason = '帧长度不足（至少需 ' + spec.size + ' 字节，实际 ' + all.length + ' 字节）';
      return result;
    }

    var payload = all.subarray(0, all.length - spec.size);
    var tail = all.subarray(all.length - spec.size, all.length);      // 收到的校验字节（按线上顺序）
    var expected = orderBytes(compute(payload, algorithm), e);        // 期望的校验字节（按线上顺序）

    result.payload = new Uint8Array(payload);
    result.expected = expected;
    result.actual = new Uint8Array(tail);
    result.expectedHex = bytesToHex(expected);
    result.actualHex = bytesToHex(tail);
    result.valid = bytesToHex(expected) === bytesToHex(tail);
    result.reason = result.valid ? 'OK' : '校验值不匹配';
    return result;
  }

  /**
   * 列出所有算法（供界面下拉框使用）。
   * @return {Array<{id: string, label: string, size: number, defaultEndian: string}>} 算法元数据数组。
   */
  function list() {
    return ALGORITHM_ORDER.map(function (id) {
      var spec = ALGORITHMS[id];
      return {
        id: spec.id,
        label: spec.label,
        size: spec.size,
        defaultEndian: spec.defaultEndian
      };
    });
  }

  /**
   * 内置自检：用 CRC Catalogue 标准测试向量校验本模块实现。
   * @return {Array<{id: string, label: string, expected: string, actual: string, pass: boolean}>} 自检结果。
   */
  function selfTest() {
    var results = [];
    ALGORITHM_ORDER.forEach(function (id) {
      var spec = ALGORITHMS[id];
      if (spec.kind !== 'crc') {
        return;
      }
      var input = toBytes(spec.checkInput);
      var actualValue = computeValue(input, id);
      results.push({
        id: id,
        label: spec.label,
        input: bytesToHex(input),
        expected: '0x' + spec.check.toString(16).toUpperCase(),
        actual: '0x' + actualValue.toString(16).toUpperCase(),
        pass: actualValue === spec.check
      });
    });
    return results;
  }

  /* ------------------------------------------------------------------ *
   * 导出
   * ------------------------------------------------------------------ */

  return {
    LITTLE_ENDIAN: LITTLE_ENDIAN,
    BIG_ENDIAN: BIG_ENDIAN,
    ALGORITHMS: ALGORITHMS,
    ALGORITHM_ORDER: ALGORITHM_ORDER,
    reflect: reflect,
    toBytes: toBytes,
    asciiToBytes: asciiToBytes,
    parseHex: parseHex,
    bytesToHex: bytesToHex,
    bytesToAscii: bytesToAscii,
    crcGeneric: crcGeneric,
    sum8: sum8,
    xor8: xor8,
    lrc: lrc,
    getSpec: getSpec,
    compute: compute,
    computeValue: computeValue,
    orderBytes: orderBytes,
    append: append,
    verify: verify,
    list: list,
    selfTest: selfTest
  };
}));
