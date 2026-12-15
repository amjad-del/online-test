/**
 * Self-contained ISO 18004 QR Code Generator (Byte mode, ECC Level M, Versions 1–16)
 * Zero external dependencies. Renders crisp SVG and Canvas for Craft Tech URLs.
 */
(function (global) {
  "use strict";

  // GF(256) log/antilog tables with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      EXP[i] = EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeRemainder(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Error Correction Level M parameters for Versions 1..16:
  // [totalCodewords, ecCodewordsPerBlock, group1Blocks, group1DataCW, group2Blocks, group2DataCW]
  const ECC_M_TABLE = [
    null,
    [26, 10, 1, 16, 0, 0],     // V1
    [44, 16, 1, 28, 0, 0],     // V2
    [70, 26, 1, 44, 0, 0],     // V3
    [100, 18, 2, 32, 0, 0],    // V4
    [134, 24, 2, 43, 0, 0],    // V5
    [172, 16, 4, 27, 0, 0],    // V6
    [196, 18, 4, 31, 0, 0],    // V7
    [242, 22, 2, 38, 2, 39],   // V8
    [292, 22, 3, 36, 2, 37],   // V9
    [346, 26, 4, 43, 1, 44],   // V10
    [404, 30, 1, 50, 4, 51],   // V11
    [466, 22, 6, 36, 2, 37],   // V12
    [532, 22, 8, 37, 1, 38],   // V13
    [581, 24, 4, 40, 5, 41],   // V14
    [655, 24, 5, 41, 5, 42],   // V15
    [733, 28, 7, 45, 3, 46]    // V16
  ];

  const ALIGNMENT_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70],
    [6, 26, 50, 74]
  ];

  function getTotalDataCodewords(version) {
    const t = ECC_M_TABLE[version];
    return t[2] * t[3] + t[4] * t[5];
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v <= 16; v++) {
      const charCountBits = v < 10 ? 8 : 16;
      const capacityBits = getTotalDataCodewords(v) * 8;
      const neededBits = 4 + charCountBits + byteLen * 8;
      if (neededBits <= capacityBits) return v;
    }
    throw new Error("URL is too long for QR code.");
  }

  function encodeDataCodewords(bytes, version) {
    const dataCW = getTotalDataCodewords(version);
    const bits = [];
    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    // Mode 0100 (Byte)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version < 10 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    const totalBits = dataCW * 8;
    const terminatorLen = Math.min(4, totalBits - bits.length);
    pushBits(0, terminatorLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const out = new Uint8Array(dataCW);
    let idx = 0;
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      out[idx++] = b;
    }
    const padBytes = [0xec, 0x11];
    let p = 0;
    while (idx < dataCW) {
      out[idx++] = padBytes[p % 2];
      p++;
    }
    return out;
  }

  function buildFinalCodewords(dataBytes, version) {
    const [, ecPerBlock, g1Blocks, g1Len, g2Blocks, g2Len] = ECC_M_TABLE[version];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;

    for (let i = 0; i < g1Blocks; i++) {
      const block = dataBytes.slice(offset, offset + g1Len);
      offset += g1Len;
      dataBlocks.push(block);
      ecBlocks.push(rsComputeRemainder(block, ecPerBlock));
    }
    for (let i = 0; i < g2Blocks; i++) {
      const block = dataBytes.slice(offset, offset + g2Len);
      offset += g2Len;
      dataBlocks.push(block);
      ecBlocks.push(rsComputeRemainder(block, ecPerBlock));
    }

    const result = [];
    const maxDataLen = Math.max(g1Len, g2Len);
    for (let col = 0; col < maxDataLen; col++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (col < dataBlocks[b].length) result.push(dataBlocks[b][col]);
      }
    }
    for (let col = 0; col < ecPerBlock; col++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        result.push(ecBlocks[b][col]);
      }
    }
    return new Uint8Array(result);
  }

  function formatBits(maskPattern) {
    // ECC M = 00
    const data = (0b00 << 3) | maskPattern;
    let rem = data << 10;
    const gen = 0b10100110111;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) rem ^= gen << (i - 10);
    }
    return ((data << 10) | rem) ^ 0b101010000010010;
  }

  function versionBits(version) {
    let rem = version << 12;
    const gen = 0b1111100100101;
    for (let i = 17; i >= 12; i--) {
      if ((rem >>> i) & 1) rem ^= gen << (i - 12);
    }
    return (version << 12) | rem;
  }

  function createEmptyMatrix(size) {
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    return { size, modules, isFunc };
  }

  function setFunctionModule(mat, r, c, dark) {
    mat.modules[r][c] = dark ? 1 : 0;
    mat.isFunc[r][c] = 1;
  }

  function drawFinder(mat, top, left) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= mat.size || c < 0 || c >= mat.size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunctionModule(mat, r, c, inOuter && (onBorder || inCenter));
      }
    }
  }

  function drawAlignment(mat, cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setFunctionModule(mat, cr + dr, cc + dc, dark);
      }
    }
  }

  function drawFunctionPatterns(mat, version) {
    const size = mat.size;
    drawFinder(mat, 0, 0);
    drawFinder(mat, 0, size - 7);
    drawFinder(mat, size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const dark = i % 2 === 0;
      setFunctionModule(mat, 6, i, dark);
      setFunctionModule(mat, i, 6, dark);
    }

    // Alignment patterns
    const pos = ALIGNMENT_POS[version];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) {
          continue;
        }
        drawAlignment(mat, pos[i], pos[j]);
      }
    }

    // Dark module + reserve format info areas
    setFunctionModule(mat, size - 8, 8, true);
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        if (!mat.isFunc[8][i]) setFunctionModule(mat, 8, i, false);
        if (!mat.isFunc[i][8]) setFunctionModule(mat, i, 8, false);
      }
      if (i < 8) {
        if (!mat.isFunc[8][size - 1 - i]) setFunctionModule(mat, 8, size - 1 - i, false);
        if (!mat.isFunc[size - 1 - i][8]) setFunctionModule(mat, size - 1 - i, 8, false);
      }
    }

    // Reserve version info if version >= 7
    if (version >= 7) {
      const vb = versionBits(version);
      for (let i = 0; i < 18; i++) {
        const dark = ((vb >>> i) & 1) === 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFunctionModule(mat, r, c, dark);
        setFunctionModule(mat, c, r, dark);
      }
    }
  }

  function placeDataBits(mat, codewords) {
    const size = mat.size;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let up = true;

    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (let lr = 0; lr < 2; lr++) {
          const c = right - lr;
          if (!mat.isFunc[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              const byte = codewords[bitIdx >>> 3];
              dark = ((byte >>> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            mat.modules[r][c] = dark ? 1 : 0;
          }
        }
      }
      up = !up;
    }
  }

  function maskCondition(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
      case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
      case 7: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
      default: return false;
    }
  }

  function applyMaskAndFormat(mat, mask) {
    const size = mat.size;
    const clone = mat.modules.map((row) => new Uint8Array(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!mat.isFunc[r][c] && maskCondition(mask, r, c)) {
          clone[r][c] ^= 1;
        }
      }
    }
    const fb = formatBits(mask);
    // Copy 1: top-left (around finder pattern), bit 0 (LSB) at (0,8) to bit 14 (MSB) at (8,0)
    for (let i = 0; i < 6; i++) {
      clone[i][8] = (fb >>> i) & 1;
    }
    clone[7][8] = (fb >>> 6) & 1;
    clone[8][8] = (fb >>> 7) & 1;
    clone[8][7] = (fb >>> 8) & 1;
    for (let i = 9; i < 15; i++) {
      clone[8][14 - i] = (fb >>> i) & 1;
    }
    // Copy 2: bottom-left & top-right, bit 0 at (8, size-1) to bit 14 at (size-1, 8)
    for (let i = 0; i < 8; i++) {
      clone[8][size - 1 - i] = (fb >>> i) & 1;
    }
    for (let i = 8; i < 15; i++) {
      clone[size - 15 + i][8] = (fb >>> i) & 1;
    }
    return clone;
  }

  function penaltyScore(modules) {
    const n = modules.length;
    let penalty = 0;

    // Rule 1: adjacent runs >= 5
    for (let r = 0; r < n; r++) {
      let runColor = modules[r][0];
      let runLen = 1;
      for (let c = 1; c < n; c++) {
        if (modules[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = modules[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
    for (let c = 0; c < n; c++) {
      let runColor = modules[0][c];
      let runLen = 1;
      for (let r = 1; r < n; r++) {
        if (modules[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = modules[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }

    // Rule 2: 2x2 blocks
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          penalty += 3;
        }
      }
    }

    // Rule 3: finder-like pattern 1011101 with 4 light modules on either side
    const patA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const patB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c <= n - 11; c++) {
        let mA = true, mB = true;
        for (let k = 0; k < 11; k++) {
          if (modules[r][c + k] !== patA[k]) mA = false;
          if (modules[r][c + k] !== patB[k]) mB = false;
        }
        if (mA || mB) penalty += 40;
      }
    }
    for (let c = 0; c < n; c++) {
      for (let r = 0; r <= n - 11; r++) {
        let mA = true, mB = true;
        for (let k = 0; k < 11; k++) {
          if (modules[r + k][c] !== patA[k]) mA = false;
          if (modules[r + k][c] !== patB[k]) mB = false;
        }
        if (mA || mB) penalty += 40;
      }
    }

    // Rule 4: dark ratio
    let darkCount = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) darkCount += modules[r][c];
    }
    const percent = (darkCount * 100) / (n * n);
    const prev5 = Math.floor(percent / 5) * 5;
    const next5 = Math.ceil(percent / 5) * 5;
    penalty += Math.min(Math.abs(prev5 - 50), Math.abs(next5 - 50)) * 2;
    return penalty;
  }

  function encodeQR(text) {
    const bytes = new TextEncoder().encode(String(text || ""));
    const version = chooseVersion(bytes.length);
    const size = version * 4 + 17;
    const dataCW = encodeDataCodewords(bytes, version);
    const finalCW = buildFinalCodewords(dataCW, version);

    const base = createEmptyMatrix(size);
    drawFunctionPatterns(base, version);
    placeDataBits(base, finalCW);

    let bestModules = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const candidate = applyMaskAndFormat(base, mask);
      const score = penaltyScore(candidate);
      if (score < bestScore) {
        bestScore = score;
        bestModules = candidate;
      }
    }
    return { size, version, modules: bestModules };
  }

  function renderQRToSvg(text, options) {
    const opts = Object.assign({ darkColor: "#063B27", lightColor: "#FFFFFF", quietZone: 4, sizePx: 240 }, options);
    const qr = encodeQR(text);
    const total = qr.size + opts.quietZone * 2;
    let paths = "";
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          paths += "M" + (c + opts.quietZone) + "," + (r + opts.quietZone) + "h1v1h-1z";
        }
      }
    }
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + " " + total +
      '" width="' + opts.sizePx + '" height="' + opts.sizePx + '" shape-rendering="crispEdges" role="img" aria-label="QR Code">' +
      '<rect width="' + total + '" height="' + total + '" fill="' + opts.lightColor + '"/>' +
      '<path d="' + paths + '" fill="' + opts.darkColor + '"/>' +
      "</svg>"
    );
  }

  function renderQRToCanvas(canvas, text, options) {
    const opts = Object.assign({ darkColor: "#063B27", lightColor: "#FFFFFF", quietZone: 4, pixelSize: 512 }, options);
    const qr = encodeQR(text);
    const total = qr.size + opts.quietZone * 2;
    const scale = Math.max(4, Math.floor(opts.pixelSize / total));
    const dim = total * scale;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = opts.lightColor;
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = opts.darkColor;
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          ctx.fillRect((c + opts.quietZone) * scale, (r + opts.quietZone) * scale, scale, scale);
        }
      }
    }
  }

  global.CraftTechQR = {
    encodeQR,
    renderQRToSvg,
    renderQRToCanvas
  };
})(window);
