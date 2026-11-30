/**
 * @file 协议解析模块：把接收到的二进制帧按用户自定义的字段定义拆解成有含义的值。
 *
 * 设计要点：
 * 1. 纯 ES5 语法 + UMD 外壳，浏览器挂 window.SerialProtocol，Node 下可直接 require 做单测。
 * 2. 字段定义支持「多字节合并」：length > 1 时按 big/little 字节序拼成一个整数。
 * 3. 偏移量基准可切换：base=1 表示「第 1 个字节」对应 offset 1（符合人类习惯），
 *    base=0 表示 0-based 下标（符合程序习惯）。内部一律换算成 0-based 再取字节。
 * 4. 所有解析都做越界保护，绝不因帧短而抛异常。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SerialProtocol = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ================================================================ *
   * 常量
   * ================================================================ */

  /** 支持的字段类型。 */
  var TYPES = [
    { id: 'uint',  label: '无符号整数' },
    { id: 'int',   label: '有符号整数' },
    { id: 'hex',   label: '原始 HEX' },
    { id: 'ascii', label: 'ASCII 字符串' },
    { id: 'bcd',   label: 'BCD 码' },
    { id: 'enum',  label: '枚举（查表）' },
    { id: 'bool',  label: '布尔' },
    { id: 'float', label: '浮点' }
  ];

  /** 需要参与数值计算的类型（hex / ascii 不做数值换算）。 */
  var NUMERIC_TYPES = { uint: 1, int: 1, bcd: 1, enum: 1, bool: 1, float: 1 };

  /** 单字段最大字节数，防止用户填出离谱的长度。 */
  var MAX_FIELD_BYTES = 8;

  /* ================================================================ *
   * 工具
   * ================================================================ */

  /**
   * 把值夹到 [min, max] 区间内。
   * @param {number} v 原值。
   * @param {number} min 下界。
   * @param {number} max 上界。
   * @return {number} 夹取后的值。
   */
  function clamp(v, min, max) {
    if (!isFinite(v)) { return min; }
    return v < min ? min : (v > max ? max : v);
  }

  /**
   * 转成安全整数，非数字时返回 fallback。
   * @param {*} v 任意值。
   * @param {number} fallback 兜底值。
   * @return {number} 整数。
   */
  function toInt(v, fallback) {
    var n = typeof v === 'number' ? v : parseInt(v, 10);
    return isFinite(n) ? Math.trunc(n) : fallback;
  }

  /**
   * 转成安全浮点数，非数字时返回 fallback。
   * @param {*} v 任意值。
   * @param {number} fallback 兜底值。
   * @return {number} 浮点数。
   */
  function toNum(v, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : fallback;
  }

  /**
   * 字节数组转大写 HEX（空格分隔），不依赖 checksum.js，便于本模块独立使用。
   * @param {Uint8Array|Array} bytes 字节序列。
   * @return {string} HEX 字符串。
   */
  function bytesToHex(bytes) {
    var out = [];
    var i = 0;
    for (i = 0; i < bytes.length; i++) {
      var s = (bytes[i] & 0xFF).toString(16).toUpperCase();
      out.push(s.length < 2 ? '0' + s : s);
    }
    return out.join(' ');
  }

  /**
   * 解析 HEX 字符串为字节数组（容错：忽略所有非十六进制字符）。
   * @param {string} text 形如 "70 00 A1" 或 "0x70,0x00"。
   * @return {Uint8Array} 字节数组；奇数个半字节时丢弃最后一个。
   */
  function parseHex(text) {
    var clean = String(text == null ? '' : text).replace(/[^0-9a-fA-F]/g, '');
    var len = Math.floor(clean.length / 2);
    var out = new Uint8Array(len);
    var i = 0;
    for (i = 0; i < len; i++) {
      out[i] = parseInt(clean.substr(i * 2, 2), 16);
    }
    return out;
  }

  /**
   * 在字节序列中查找子序列的首次出现位置。
   * @param {Uint8Array} buf 被搜索的序列。
   * @param {Uint8Array} pat 目标序列。
   * @param {number} from 起始下标。
   * @return {number} 找到返回下标，否则 -1。
   */
  function indexOfBytes(buf, pat, from) {
    if (!pat || pat.length === 0) { return -1; }
    var start = from > 0 ? from : 0;
    var i = start;
    var j = 0;
    for (i = start; i <= buf.length - pat.length; i++) {
      var hit = true;
      for (j = 0; j < pat.length; j++) {
        if (buf[i + j] !== pat[j]) { hit = false; break; }
      }
      if (hit) { return i; }
    }
    return -1;
  }

  /* ================================================================ *
   * 默认值构造
   * ================================================================ */

  /**
   * 创建一个字段定义。
   * @param {Object} [overrides] 覆盖属性。
   * @return {Object} 字段对象。
   */
  function createField(overrides) {
    var f = {
      name: '新字段',
      offset: 1,        // 起始位置，按协议的 base 解释
      length: 1,        // 字节数，>1 即多字节合并
      type: 'uint',     // 见 TYPES
      endian: 'big',    // 多字节时的字节序
      scale: 1,         // 系数：最终值 = 原始值 * scale + bias
      bias: 0,          // 偏置
      unit: '',         // 单位
      decimals: 0,      // 小数位数
      enumMap: []       // [{value:number, text:string}]
    };
    if (overrides) {
      for (var k in overrides) {
        if (Object.prototype.hasOwnProperty.call(overrides, k)) { f[k] = overrides[k]; }
      }
    }
    return f;
  }

  /**
   * 创建一个协议定义。
   * @param {Object} [overrides] 覆盖属性。
   * @return {Object} 协议对象。
   */
  function createProtocol(overrides) {
    var p = {
      name: '自定义协议',
      base: 1,            // 1 = 第 1 个字节记为 offset 1；0 = 0-based 下标
      header: '',         // 帧头 HEX（用于按协议切帧），留空则不做帧头匹配
      frameLength: 0,     // 固定帧长（0 = 由帧头之间距离决定，或沿用时间间隔分帧）
      fields: []
    };
    if (overrides) {
      for (var k in overrides) {
        if (Object.prototype.hasOwnProperty.call(overrides, k)) { p[k] = overrides[k]; }
      }
    }
    return p;
  }

  /**
   * 规范化协议：修正非法值，保证后续解析不会因脏数据崩溃。
   * @param {Object} proto 原始协议对象。
   * @return {Object} 规范化后的新对象（不修改入参）。
   */
  function normalize(proto) {
    var src = proto || {};
    var out = createProtocol({
      name: typeof src.name === 'string' && src.name ? src.name : '自定义协议',
      base: src.base === 0 ? 0 : 1,
      header: typeof src.header === 'string' ? src.header : '',
      frameLength: clamp(toInt(src.frameLength, 0), 0, 65535)
    });
    var fields = Array.isArray(src.fields) ? src.fields : [];
    var i = 0;
    for (i = 0; i < fields.length; i++) {
      var f = fields[i] || {};
      var type = String(f.type || 'uint');
      var known = false;
      var t = 0;
      for (t = 0; t < TYPES.length; t++) {
        if (TYPES[t].id === type) { known = true; break; }
      }
      if (!known) { type = 'uint'; }
      out.fields.push(createField({
        name: typeof f.name === 'string' && f.name ? f.name : '字段' + (i + 1),
        offset: clamp(toInt(f.offset, 1), -65535, 65535),
        length: clamp(toInt(f.length, 1), 1, MAX_FIELD_BYTES),
        type: type,
        endian: f.endian === 'little' ? 'little' : 'big',
        scale: toNum(f.scale, 1),
        bias: toNum(f.bias, 0),
        unit: typeof f.unit === 'string' ? f.unit : '',
        decimals: clamp(toInt(f.decimals, 0), 0, 10),
        enumMap: normalizeEnumMap(f.enumMap)
      }));
    }
    return out;
  }

  /**
   * 规范化枚举映射表。
   * @param {*} map 任意输入（数组 / 对象 / 字符串）。
   * @return {Array<{value: number, text: string}>} 规范化的映射表。
   */
  function normalizeEnumMap(map) {
    var out = [];
    if (typeof map === 'string') {
      return parseEnumMap(map);
    }
    if (Array.isArray(map)) {
      var i = 0;
      for (i = 0; i < map.length; i++) {
        var item = map[i];
        if (item == null) { continue; }
        if (typeof item === 'object') {
          var v = toInt(item.value, NaN);
          if (!isFinite(v)) { continue; }
          out.push({ value: v, text: String(item.text == null ? '' : item.text) });
        } else {
          // 允许 ["1=加热故障", "2=缺水故障"] 这种简写
          var pair = parseEnumLine(String(item));
          if (pair) { out.push(pair); }
        }
      }
      return out;
    }
    if (map && typeof map === 'object') {
      for (var key in map) {
        if (!Object.prototype.hasOwnProperty.call(map, key)) { continue; }
        var n = toInt(key, NaN);
        if (!isFinite(n)) { continue; }
        out.push({ value: n, text: String(map[key]) });
      }
      out.sort(function (a, b) { return a.value - b.value; });
    }
    return out;
  }

  /**
   * 解析单行枚举文本，支持 "1=加热故障" / "1:加热故障" / "0x0A=xx"。
   * @param {string} line 单行文本。
   * @return {Object|null} {value, text}，解析失败返回 null。
   */
  function parseEnumLine(line) {
    var m = /^\s*(0[xX][0-9a-fA-F]+|\d+)\s*[=:：]\s*(.+?)\s*$/.exec(String(line));
    if (!m) { return null; }
    var v = m[1].toLowerCase().indexOf('0x') === 0 ? parseInt(m[1], 16) : parseInt(m[1], 10);
    if (!isFinite(v)) { return null; }
    return { value: v, text: m[2] };
  }

  /**
   * 解析多行枚举文本。
   * @param {string} text 多行文本，每行 "值=含义"。
   * @return {Array<{value: number, text: string}>} 映射表。
   */
  function parseEnumMap(text) {
    var out = [];
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var i = 0;
    for (i = 0; i < lines.length; i++) {
      var pair = parseEnumLine(lines[i]);
      if (pair) { out.push(pair); }
    }
    return out;
  }

  /**
   * 枚举映射表转回多行文本。
   * @param {Array<{value: number, text: string}>} map 映射表。
   * @return {string} 形如 "1=加热故障\n2=缺水故障"。
   */
  function enumMapToText(map) {
    var list = normalizeEnumMap(map);
    var out = [];
    var i = 0;
    for (i = 0; i < list.length; i++) {
      out.push(list[i].value + '=' + list[i].text);
    }
    return out.join('\n');
  }

  /**
   * 在枚举表中查找含义。
   * @param {Array<{value: number, text: string}>} map 映射表。
   * @param {number} value 待查值。
   * @return {string} 命中的文本；未命中返回 ''。
   */
  function lookupEnum(map, value) {
    var list = normalizeEnumMap(map);
    var i = 0;
    for (i = 0; i < list.length; i++) {
      if (list[i].value === value) { return list[i].text; }
    }
    return '';
  }

  /* ================================================================ *
   * 取值：多字节合并的核心
   * ================================================================ */

  /**
   * 读取无符号整数（多字节合并）。
   * @param {Uint8Array} bytes 帧数据。
   * @param {number} start 起始下标（0-based）。
   * @param {number} length 字节数。
   * @param {string} endian 'big' | 'little'。
   * @return {number} 合并后的整数。
   */
  function readUInt(bytes, start, length, endian) {
    var v = 0;
    var i = 0;
    if (endian === 'little') {
      // 小端：最后一字节是最高位
      for (i = length - 1; i >= 0; i--) {
        v = v * 256 + (bytes[start + i] & 0xFF);
      }
    } else {
      // 大端：首字节是最高位，如 00 32 → 0x0032 = 50
      for (i = 0; i < length; i++) {
        v = v * 256 + (bytes[start + i] & 0xFF);
      }
    }
    return v;
  }

  /**
   * 把无符号整数按位宽解释为有符号数（二进制补码）。
   * @param {number} v 无符号值。
   * @param {number} length 字节数。
   * @return {number} 有符号值。
   */
  function toSigned(v, length) {
    var bits = length * 8;
    var signBit = 1 << (bits - 1);
    if (bits >= 32) {
      return v >= Math.pow(2, bits - 1) ? v - Math.pow(2, bits) : v;
    }
    if (v & signBit) {
      return v - Math.pow(2, bits);
    }
    return v;
  }

  /**
   * 读取 BCD 码：每字节两位十进制，如 0x00 0x32 → 32。
   * @param {Uint8Array} bytes 帧数据。
   * @param {number} start 起始下标。
   * @param {number} length 字节数。
   * @param {string} endian 'big'：首字节是高位；'little'：末字节是高位。
   * @return {number|null} BCD 值；含非 BCD 字节（如 0xFF）时返回 null。
   */
  function readBcd(bytes, start, length, endian) {
    var digits = '';
    var i = 0;
    for (i = 0; i < length; i++) {
      var idx = endian === 'little' ? (start + length - 1 - i) : (start + i);
      var b = bytes[idx] & 0xFF;
      var hi = (b >> 4) & 0x0F;
      var lo = b & 0x0F;
      if (hi > 9 || lo > 9) { return null; }
      digits += String(hi) + String(lo);
    }
    return parseInt(digits, 10);
  }

  /**
   * 读取 IEEE754 浮点（4 字节 float32 / 8 字节 float64）。
   * @param {Uint8Array} bytes 帧数据。
   * @param {number} start 起始下标。
   * @param {number} length 字节数（4 或 8）。
   * @param {string} endian 'big' | 'little'。
   * @return {number} 浮点值；长度不支持时返回 NaN。
   */
  function readFloat(bytes, start, length, endian) {
    if (length !== 4 && length !== 8) { return NaN; }
    var buf = new ArrayBuffer(length);
    var view = new Uint8Array(buf);
    var i = 0;
    for (i = 0; i < length; i++) {
      view[i] = bytes[start + i] & 0xFF;
    }
    var dv = new DataView(buf);
    return length === 4 ? dv.getFloat32(0, endian !== 'big') : dv.getFloat64(0, endian !== 'big');
  }

  /**
   * 字节序列转 ASCII 字符串，控制字符显示为 '.'。
   * @param {Uint8Array} bytes 帧数据。
   * @param {number} start 起始下标。
   * @param {number} length 字节数。
   * @return {string} 字符串。
   */
  function readAscii(bytes, start, length) {
    var out = '';
    var i = 0;
    for (i = 0; i < length; i++) {
      var b = bytes[start + i] & 0xFF;
      out += (b < 0x20 || b === 0x7F) ? '.' : String.fromCharCode(b);
    }
    return out;
  }

  /* ================================================================ *
   * 帧解析
   * ================================================================ */

  /**
   * 按协议解析一帧数据。
   * @param {Uint8Array|Array} bytes 帧字节。
   * @param {Object} proto 协议定义（内部会先 normalize）。
   * @return {{ok: boolean, length: number, fields: Array, errors: Array<string>}} 解析结果。
   */
  function parseFrame(bytes, proto) {
    var buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    var p = normalize(proto);
    var result = { ok: true, length: buf.length, fields: [], errors: [] };
    var i = 0;

    for (i = 0; i < p.fields.length; i++) {
      var def = p.fields[i];
      // 用户填写的 offset 按 base 解释，换算成内部 0-based 下标
      var start = def.offset - (p.base === 1 ? 1 : 0);
      var item = {
        index: i,
        name: def.name,
        type: def.type,
        start: start,
        length: def.length,
        // 展示用的位置区间（按 base 换算回用户视角）
        from: start + (p.base === 1 ? 1 : 0),
        to: start + def.length - 1 + (p.base === 1 ? 1 : 0),
        rawHex: '',
        raw: null,
        value: null,
        text: '',
        meaning: '',
        unit: def.unit,
        endian: def.endian,
        error: null
      };

      // 越界保护：起始位置非法或数据不足
      if (start < 0 || start >= buf.length) {
        item.error = start < 0 ? '起始位置非法（< 1）' : '起始位置超出帧长';
        item.text = '—';
        result.fields.push(item);
        result.errors.push('字段「' + def.name + '」' + item.error);
        continue;
      }

      var avail = Math.min(def.length, buf.length - start);
      var slice = buf.subarray(start, start + avail);
      item.rawHex = bytesToHex(slice);

      if (avail < def.length) {
        item.error = '数据不足（需要 ' + def.length + ' 字节，实际 ' + avail + ' 字节）';
      }

      var numeric = Object.prototype.hasOwnProperty.call(NUMERIC_TYPES, def.type);
      var rawValue = null;

      if (def.type === 'hex') {
        item.text = item.rawHex;
      } else if (def.type === 'ascii') {
        item.text = readAscii(buf, start, avail);
      } else if (def.type === 'float') {
        if (avail === def.length && (def.length === 4 || def.length === 8)) {
          rawValue = readFloat(buf, start, def.length, def.endian);
        } else {
          item.error = item.error || '浮点仅支持 4 或 8 字节';
        }
      } else if (def.type === 'bcd') {
        rawValue = readBcd(buf, start, avail, def.endian);
        if (rawValue === null) {
          item.error = item.error || '含非 BCD 字节';
        }
      } else if (def.type === 'int') {
        rawValue = toSigned(readUInt(buf, start, avail, def.endian), def.length);
      } else {
        // uint / enum / bool 都先按无符号整数读
        rawValue = readUInt(buf, start, avail, def.endian);
      }

      if (rawValue !== null && isFinite(rawValue)) {
        item.raw = rawValue;
        if (def.type === 'bool') {
          item.text = rawValue !== 0 ? '真 (true)' : '假 (false)';
        } else if (def.type === 'hex' || def.type === 'ascii') {
          // 已在上面处理
        } else {
          var v = rawValue * def.scale + def.bias;
          item.value = v;
          item.text = formatNumber(v, def.decimals);
          if (def.unit) { item.text += ' ' + def.unit; }
          if (def.type === 'enum') {
            var meaning = lookupEnum(def.enumMap, rawValue);
            item.meaning = meaning || ('未定义(' + rawValue + ')');
          }
        }
      } else if (def.type !== 'hex' && def.type !== 'ascii' && !item.text) {
        item.text = '—';
      }

      result.fields.push(item);
    }

    result.ok = result.errors.length === 0;
    return result;
  }

  /**
   * 按小数位格式化数字。
   * @param {number} v 数值。
   * @param {number} decimals 小数位数。
   * @return {string} 格式化字符串。
   */
  function formatNumber(v, decimals) {
    if (!isFinite(v)) { return '—'; }
    var d = clamp(toInt(decimals, 0), 0, 10);
    if (d === 0) { return String(Math.round(v)); }
    return v.toFixed(d);
  }

  /**
   * 按帧头 / 固定帧长从字节流中切出完整帧。
   *
   * 两种模式：
   * - 配置了 frameLength：从帧头起截取固定长度；
   * - 未配置 frameLength：以「本帧头 → 下一帧头」之间的内容为一帧。
   *
   * @param {Uint8Array} buf 累积缓冲区。
   * @param {Object} proto 协议定义。
   * @return {{frames: Array<Uint8Array>, rest: Uint8Array}} 切出的帧与剩余数据。
   */
  function findFrames(buf, proto) {
    var p = normalize(proto);
    var frames = [];
    var header = parseHex(p.header);
    var len = p.frameLength;
    var i = 0;
    var consumed = 0;

    if (header.length === 0 && len <= 0) {
      return { frames: frames, rest: new Uint8Array(buf) };
    }

    while (i <= buf.length) {
      var start = -1;
      if (header.length > 0) {
        start = indexOfBytes(buf, header, i);
        if (start < 0) {
          // 剩余数据里没有帧头：保留最后 header.length-1 字节（可能是不完整的帧头）。
          // 注意只能往后推进 consumed，不能回退，否则会把已消费的数据重复解析。
          consumed = Math.max(consumed, buf.length - (header.length - 1));
          break;
        }
      } else {
        start = i;
      }

      if (len > 0) {
        if (buf.length - start < len) {
          consumed = start;
          break;
        }
        frames.push(new Uint8Array(buf.subarray(start, start + len)));
        i = start + len;
        consumed = start + len;
      } else if (header.length > 0) {
        var next = indexOfBytes(buf, header, start + header.length);
        if (next < 0) {
          // 还没收到下一个帧头，等待更多数据（但至少要有最小长度才可能是完整帧）
          consumed = start;
          break;
        }
        frames.push(new Uint8Array(buf.subarray(start, next)));
        i = next;
        consumed = next;
      } else {
        break;
      }
    }

    return { frames: frames, rest: new Uint8Array(buf.subarray(consumed)) };
  }

  /**
   * 判断一帧数据是否以指定帧头开头。
   * 未配置帧头（空字符串）时视为「不过滤」，恒返回 true。
   * @param {Uint8Array|Array} bytes 帧数据。
   * @param {string} headerHex 帧头 HEX，如 "70 00 A1"；留空表示不限制。
   * @return {boolean} 匹配（或未配置帧头）返回 true。
   */
  function matchesHeader(bytes, headerHex) {
    var header = parseHex(headerHex);
    if (header.length === 0) { return true; }
    var buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (buf.length < header.length) { return false; }
    var i = 0;
    for (i = 0; i < header.length; i++) {
      if (buf[i] !== header[i]) { return false; }
    }
    return true;
  }

  /* ================================================================ *
   * 内置示例
   * ================================================================ */

  /**
   * 返回一个示例协议（对应 17 字节状态帧）。
   * 字段含义来自用户示例，可直接改成自己的协议。
   * @return {Object} 协议定义。
   */
  function sampleProtocol() {
    return createProtocol({
      name: '示例：设备状态帧（17 字节）',
      base: 1,
      header: '70 00 A1 0C',
      frameLength: 17,
      fields: [
        createField({ name: '帧头', offset: 1, length: 4, type: 'hex' }),
        createField({ name: '命令字', offset: 5, length: 1, type: 'hex' }),
        createField({
          name: '错误码',
          offset: 6,
          length: 1,
          type: 'enum',
          enumMap: [
            { value: 0, text: '正常' },
            { value: 1, text: '加热故障' },
            { value: 2, text: '缺水故障' },
            { value: 3, text: '开门超时故障' }
          ]
        }),
        createField({ name: '保留字节', offset: 7, length: 8, type: 'hex' }),
        // 00 32 → 大端合并 = 0x0032 = 50 ml（多字节合并的典型用法）
        createField({ name: '水量', offset: 15, length: 2, type: 'uint', endian: 'big', unit: 'ml' }),
        createField({ name: '校验字节', offset: 17, length: 1, type: 'hex' })
      ]
    });
  }

  /* ================================================================ *
   * 自检
   * ================================================================ */

  /**
   * 模块自检：验证多字节合并、枚举、BCD、有符号、切帧等核心能力。
   * @return {Array<{name: string, pass: boolean, detail: string}>} 自检结果。
   */
  function selfTest() {
    var out = [];
    /**
     * 记录一条自检。
     * @param {string} name 名称。
     * @param {*} actual 实际值。
     * @param {*} expected 期望值。
     * @return {void}
     */
    function check(name, actual, expected) {
      var pass = String(actual) === String(expected);
      out.push({ name: name, pass: pass, detail: '期望 ' + expected + '，实际 ' + actual });
    }

    var frame = parseHex('70 00 A1 0C 44 00 00 00 10 18 00 00 00 00 00 32 91');
    var proto = sampleProtocol();
    var r = parseFrame(frame, proto);
    check('帧长', r.length, 17);
    check('错误码原始值', r.fields[2].raw, 0);
    check('错误码含义', r.fields[2].meaning, '正常');
    check('水量原始字节', r.fields[4].rawHex, '00 32');
    check('水量合并值', r.fields[4].value, 50);
    check('水量显示', r.fields[4].text, '50 ml');

    // 大端 vs 小端
    var two = parseHex('00 32');
    check('大端合并 00 32', readUInt(two, 0, 2, 'big'), 50);
    check('小端合并 00 32', readUInt(two, 0, 2, 'little'), 12800);

    // 有符号
    check('有符号 0xFF(-1)', toSigned(readUInt(parseHex('FF'), 0, 1, 'big'), 1), -1);
    check('有符号 0x7F(127)', toSigned(readUInt(parseHex('7F'), 0, 1, 'big'), 1), 127);

    // BCD
    check('BCD 00 32', readBcd(parseHex('00 32'), 0, 2, 'big'), 32);
    check('BCD 12 34', readBcd(parseHex('12 34'), 0, 2, 'big'), 1234);

    // 系数与偏置
    var scaled = parseFrame(parseHex('00 64'), createProtocol({
      base: 1,
      fields: [createField({ name: '温度', offset: 1, length: 2, type: 'int', scale: 0.1, decimals: 1, unit: '℃' })]
    }));
    check('系数换算 100*0.1', scaled.fields[0].text, '10.0 ℃');

    // 枚举未命中
    var unknown = parseFrame(parseHex('09'), createProtocol({
      base: 1,
      fields: [createField({ name: '状态', offset: 1, length: 1, type: 'enum', enumMap: [{ value: 1, text: '故障' }] })]
    }));
    check('枚举未定义', unknown.fields[0].meaning, '未定义(9)');

    // 越界保护
    var shortFrame = parseFrame(parseHex('01 02'), createProtocol({
      base: 1,
      fields: [createField({ name: '四字节', offset: 1, length: 4, type: 'uint' })]
    }));
    check('短帧不崩溃', shortFrame.fields.length, 1);
    check('短帧标记错误', shortFrame.fields[0].error !== null, true);

    // 切帧
    var stream = parseHex('FF 70 00 A1 0C 01 02 03 70 00 A1 0C 04 05 06');
    var cut = findFrames(stream, createProtocol({ base: 1, header: '70 00 A1 0C', frameLength: 7 }));
    check('切帧数量', cut.frames.length, 2);
    check('切帧第1帧', bytesToHex(cut.frames[0]), '70 00 A1 0C 01 02 03');
    check('切帧第2帧', bytesToHex(cut.frames[1]), '70 00 A1 0C 04 05 06');

    // 枚举文本解析
    check('枚举文本解析', enumMapToText(parseEnumMap('1=加热故障\n2=缺水故障')), '1=加热故障\n2=缺水故障');

    // 帧头匹配
    check('帧头匹配 70 00 A1', matchesHeader(parseHex('70 00 A1 0C 44'), '70 00 A1'), true);
    check('帧头不匹配', matchesHeader(parseHex('FF 00 A1 0C 44'), '70 00 A1'), false);
    check('未配置帧头不过滤', matchesHeader(parseHex('FF FF FF'), ''), true);
    check('帧比帧头短', matchesHeader(parseHex('70 00'), '70 00 A1'), false);
    check('帧头长度等于帧长', matchesHeader(parseHex('70 00 A1'), '70 00 A1'), true);

    return out;
  }

  /* ================================================================ *
   * 导出
   * ================================================================ */
  return {
    TYPES: TYPES,
    MAX_FIELD_BYTES: MAX_FIELD_BYTES,
    createField: createField,
    createProtocol: createProtocol,
    normalize: normalize,
    normalizeEnumMap: normalizeEnumMap,
    parseEnumMap: parseEnumMap,
    parseEnumLine: parseEnumLine,
    enumMapToText: enumMapToText,
    lookupEnum: lookupEnum,
    parseFrame: parseFrame,
    findFrames: findFrames,
    matchesHeader: matchesHeader,
    readUInt: readUInt,
    readBcd: readBcd,
    readFloat: readFloat,
    toSigned: toSigned,
    bytesToHex: bytesToHex,
    parseHex: parseHex,
    formatNumber: formatNumber,
    sampleProtocol: sampleProtocol,
    selfTest: selfTest
  };
}));
