// glow.js
// 사용: import { initGlow } from "./glow.js";
// const destroy = initGlow(document.querySelector("canvas"));
//
// canvas CSS: display: block; width: 100%; height: 100%;
// 부모 섹션의 aspect-ratio: 16 / 9, 모바일에서는 1 / 1.
// 원본 이미지 기반 UV 변형 방식. 브라우저 실기 테스트는 미실시.

const IMG_URL = "assets/process-horizon.avif";

export function initGlow(canvas) {
  if (!canvas) return () => {};

  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });

  // WebGL 실패 시 투명 캔버스 유지
  const fallback = () => {
    canvas.style.background = "transparent";
    canvas.style.opacity = "0";
    return () => {};
  };

  if (!gl) return fallback();

  const vertexSource = `
    attribute vec2 a_position;

    varying vec2 v_uv;

    void main() {
      v_uv = a_position * 0.5 + 0.5;
      v_uv.y = 1.0 - v_uv.y;

      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  `;

  const fragmentSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif

    uniform sampler2D u_image;
    uniform vec2 u_resolution;
    uniform vec2 u_imageSize;
    uniform float u_time;
    uniform float u_motion;
    uniform float u_hover[6];

    varying vec2 v_uv;

    const float HORIZON = 0.517;
    const float TAU = 6.28318530718;
    const float BLEND = 0.026;

    // object-fit: cover
    vec2 coverUV(vec2 uv) {
      float screenRatio = u_resolution.x / u_resolution.y;
      float imageRatio = u_imageSize.x / u_imageSize.y;

      vec2 scale = vec2(
        min(screenRatio / imageRatio, 1.0),
        min(imageRatio / screenRatio, 1.0)
      );

      return (uv - 0.5) * scale + 0.5;
    }

    // 컬럼 경계에서 부드럽게 교차하는 마스크
    float columnMask(float x, float left, float right) {
      float a = smoothstep(
        left - BLEND,
        left + BLEND,
        x
      );

      float b = 1.0 - smoothstep(
        right - BLEND,
        right + BLEND,
        x
      );

      return a * b;
    }

    // 각 컬럼의 독립적인 움직임 계산
    // 반환값: 가로 변위, 세로 변위, 밝기, 수평선 반짝임
    vec4 columnMotion(
      vec2 uv,
      float left,
      float right,
      float period,
      float phase,
      float hover
    ) {
      float t = u_time * TAU / (period * 0.45) + phase;

      float center = (left + right) * 0.5;
      float width = right - left;

      float localX = (uv.x - center) / width;

      float upper = 1.0 - smoothstep(
        HORIZON - 0.012,
        HORIZON + 0.012,
        uv.y
      );

      float lower = 1.0 - upper;

      float above = clamp(
        (HORIZON - uv.y) / HORIZON,
        0.0,
        1.0
      );

      float below = clamp(
        (uv.y - HORIZON) / (1.0 - HORIZON),
        0.0,
        1.0
      );

      // 수평선과 이미지 외곽을 고정해 원본 형태 유지
      float upperEnvelope =
        sin(above * 3.14159265) *
        smoothstep(0.0, 0.08, above);

      float lowerEnvelope =
        sin(below * 3.14159265) *
        smoothstep(0.0, 0.06, below);

      float amplitude = 1.0 + hover * 1.65;

      // 상단: 천천히 위로 번지는 빛
      float rising =
        sin(t - above * 2.4 + localX * 0.8) * 0.65 +
        sin(t * 0.57 - above * 4.2 + 1.7) * 0.35;

      float upperY =
        upperEnvelope *
        (0.006 + rising * 0.06) *
        amplitude;

      float upperX =
        sin(t * 0.72 - above * 2.8 + localX) *
        upperEnvelope *
        0.018 *
        amplitude;

      // 하단: 반사광의 잔잔한 가로 물결
      float ripple =
        sin(below * 14.0 - t * 1.1 + localX * 1.2) *
        0.65 +
        sin(below * 25.0 + t * 0.63 + phase) *
        0.35;

      float lowerX =
        ripple *
        lowerEnvelope *
        0.02 *
        amplitude;

      float lowerY =
        sin(below * 9.0 - t * 0.8) *
        lowerEnvelope *
        0.006 *
        amplitude;

      // 컬럼별 밝기 호흡
      float breath =
        sin(t + 0.8) * 0.65 +
        sin(t * 0.43 + phase * 0.7) * 0.35;

      float upperLight =
        breath *
        upperEnvelope *
        0.22;

      float lowerLight =
        (
          sin(t * 0.81 - below * 2.5) * 0.65 +
          sin(t * 0.39 + phase) * 0.35
        ) *
        lowerEnvelope *
        0.26;

      // 수평선 주변의 집중된 광량
      float distanceToHorizon = abs(uv.y - HORIZON);

      float horizonGlow = exp(
        -pow(distanceToHorizon / 0.023, 2.0)
      );

      float shimmer =
        0.5 +
        0.5 * sin(t * 1.12 + localX * 2.1);

      float horizonLight =
        horizonGlow *
        (0.05 + shimmer * 0.25 + hover * 0.3);

      // 포인터 반응은 기존 빛이 있는 영역 위주로 적용
      float hoverLight =
        hover *
        (
          upper * upperEnvelope * 0.25 +
          lower * lowerEnvelope * 0.2
        );

      return vec4(
        upper * upperX + lower * lowerX,
        upper * upperY + lower * lowerY,
        upper * upperLight + lower * lowerLight + hoverLight,
        horizonLight
      );
    }

    void main() {
      vec2 uv = coverUV(v_uv);

      // 원본 이미지 기준 6개 컬럼 경계
      float w0 = columnMask(uv.x, -0.1, 0.153);
      float w1 = columnMask(uv.x, 0.153, 0.322);
      float w2 = columnMask(uv.x, 0.322, 0.496);
      float w3 = columnMask(uv.x, 0.496, 0.662);
      float w4 = columnMask(uv.x, 0.662, 0.833);
      float w5 = columnMask(uv.x, 0.833, 1.1);

      // 컬럼마다 서로 다른 주기와 위상
      vec4 m0 = columnMotion(
        uv, 0.000, 0.153, 13.7, 0.3, u_hover[0]
      );

      vec4 m1 = columnMotion(
        uv, 0.153, 0.322, 17.3, 2.1, u_hover[1]
      );

      vec4 m2 = columnMotion(
        uv, 0.322, 0.496, 11.9, 4.7, u_hover[2]
      );

      vec4 m3 = columnMotion(
        uv, 0.496, 0.662, 19.1, 1.4, u_hover[3]
      );

      vec4 m4 = columnMotion(
        uv, 0.662, 0.833, 15.6, 3.8, u_hover[4]
      );

      vec4 m5 = columnMotion(
        uv, 0.833, 1.000, 21.4, 5.2, u_hover[5]
      );

      // 텍스처 자체를 여러 장 섞지 않고
      // 변위 벡터만 블렌딩하여 색 번짐과 이음새 방지
      float totalWeight = max(
        w0 + w1 + w2 + w3 + w4 + w5,
        0.0001
      );

      vec4 motion = (
        m0 * w0 +
        m1 * w1 +
        m2 * w2 +
        m3 * w3 +
        m4 * w4 +
        m5 * w5
      ) / totalWeight;

      motion *= u_motion;

      // 이미지 좌우 외곽 고정
      float edgeMask =
        smoothstep(0.0, 0.025, uv.x) *
        (1.0 - smoothstep(0.975, 1.0, uv.x));

      vec2 sampleUV = uv;

      sampleUV = clamp(
        sampleUV,
        vec2(0.001),
        vec2(0.999)
      );

      vec4 original = texture2D(u_image, sampleUV);

      vec3 color = original.rgb;

      // RGB 채널별 색상 변경 없이 광량만 조절
      float luminance = dot(
        color,
        vec3(0.2126, 0.7152, 0.0722)
      );

      float lightMask = smoothstep(
        0.025,
        0.45,
        luminance
      );

      float gain =
        1.0 +
        (motion.z + motion.w) * lightMask;

      // 밝은 영역의 채널 클리핑 방지
      float peak = max(
        max(color.r, color.g),
        color.b
      );

      gain = min(
        gain,
        1.0 / max(peak, 0.0001)
      );

      color *= gain;

      gl_FragColor = vec4(color, original.a);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);

    if (!shader) {
      throw new Error("Shader creation failed.");
    }

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(error);
    }

    return shader;
  }

  let program;
  let vertexShader;
  let fragmentShader;
  let buffer;
  let texture;

  function releaseGL() {
    if (texture) gl.deleteTexture(texture);
    if (buffer) gl.deleteBuffer(buffer);
    if (program) gl.deleteProgram(program);
    if (vertexShader) gl.deleteShader(vertexShader);
    if (fragmentShader) gl.deleteShader(fragmentShader);
  }

  try {
    vertexShader = compileShader(
      gl.VERTEX_SHADER,
      vertexSource
    );

    fragmentShader = compileShader(
      gl.FRAGMENT_SHADER,
      fragmentSource
    );

    program = gl.createProgram();

    if (!program) {
      throw new Error("Program creation failed.");
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }

    gl.useProgram(program);

    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        -1, -1,
         1, -1,
        -1,  1,
        -1,  1,
         1, -1,
         1,  1,
      ]),
      gl.STATIC_DRAW
    );

    const position = gl.getAttribLocation(
      program,
      "a_position"
    );

    gl.enableVertexAttribArray(position);

    gl.vertexAttribPointer(
      position,
      2,
      gl.FLOAT,
      false,
      0,
      0
    );

    texture = gl.createTexture();

    if (!buffer || !texture) {
      throw new Error("WebGL resource creation failed.");
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_S,
      gl.CLAMP_TO_EDGE
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_T,
      gl.CLAMP_TO_EDGE
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MAG_FILTER,
      gl.LINEAR
    );

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    // 이미지 로딩 전까지 투명 상태
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0])
    );

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  } catch (error) {
    console.warn("[glow.js]", error);
    releaseGL();
    return fallback();
  }

  const uniforms = {
    image: gl.getUniformLocation(program, "u_image"),
    resolution: gl.getUniformLocation(program, "u_resolution"),
    imageSize: gl.getUniformLocation(program, "u_imageSize"),
    time: gl.getUniformLocation(program, "u_time"),
    motion: gl.getUniformLocation(program, "u_motion"),
    hover: gl.getUniformLocation(program, "u_hover[0]"),
  };

  gl.uniform1i(uniforms.image, 0);

  const boundaries = [
    0.000,
    0.153,
    0.322,
    0.496,
    0.662,
    0.833,
    1.000,
  ];

  const hoverCurrent = new Float32Array(6);
  const hoverTarget = new Float32Array(6);

  const motionQuery = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  );

  let reducedMotion = motionQuery.matches;
  let visible = false;
  let ready = false;
  let disposed = false;
  let raf = 0;
  let lastTime = null;
  let elapsed = 0;

  let imageWidth = 1;
  let imageHeight = 1;

  let pointerX = null;
  let pointerY = null;

  const previousOpacity = canvas.style.opacity;

  canvas.style.opacity = "0";

  const clamp = (value, min, max) =>
    Math.max(min, Math.min(max, value));

  function smoothstep(min, max, value) {
    const x = clamp(
      (value - min) / (max - min),
      0,
      1
    );

    return x * x * (3 - 2 * x);
  }

  // 포인터 좌표를 cover 처리된 원본 이미지 좌표로 변환
  function updateHoverTarget() {
    hoverTarget.fill(0);

    if (
      pointerX === null ||
      pointerY === null ||
      reducedMotion ||
      !ready
    ) {
      return;
    }

    const rect = canvas.getBoundingClientRect();

    if (!rect.width || !rect.height) return;

    const screenX = (pointerX - rect.left) / rect.width;
    const screenY = (pointerY - rect.top) / rect.height;

    if (
      screenX < 0 ||
      screenX > 1 ||
      screenY < 0 ||
      screenY > 1
    ) {
      return;
    }

    const screenRatio = rect.width / rect.height;
    const imageRatio = imageWidth / imageHeight;

    const scaleX = Math.min(
      screenRatio / imageRatio,
      1
    );

    const x = (screenX - 0.5) * scaleX + 0.5;

    const weights = new Float32Array(6);
    const blend = 0.026;

    for (let i = 0; i < 6; i++) {
      const left = boundaries[i];
      const right = boundaries[i + 1];

      const a = i === 0
        ? 1
        : smoothstep(left - blend, left + blend, x);

      const b = i === 5
        ? 1
        : 1 - smoothstep(right - blend, right + blend, x);

      weights[i] = a * b;
    }

    // 현재 컬럼에서 이웃 컬럼으로 부드럽게 확산
    for (let i = 0; i < 6; i++) {
      let influence = 0;

      for (let j = 0; j < 6; j++) {
        const distance = Math.abs(i - j);

        const spread = Math.exp(
          -(distance * distance) / (2 * 0.72 * 0.72)
        );

        influence += weights[j] * spread;
      }

      hoverTarget[i] = Math.min(influence, 1);
    }
  }

  function resize() {
    if (disposed) return;

    const rect = canvas.getBoundingClientRect();

    const dpr = Math.min(
      window.devicePixelRatio || 1,
      2
    );

    const maxSize = gl.getParameter(gl.MAX_VIEWPORT_DIMS);

    const width = Math.min(
      maxSize[0],
      Math.max(1, Math.round(rect.width * dpr))
    );

    const height = Math.min(
      maxSize[1],
      Math.max(1, Math.round(rect.height * dpr))
    );

    if (
      canvas.width !== width ||
      canvas.height !== height
    ) {
      canvas.width = width;
      canvas.height = height;
    }

    gl.viewport(0, 0, width, height);

    updateHoverTarget();

    if (ready && visible && !document.hidden) {
      draw();
      start();
    }
  }

  function draw() {
    if (
      !ready ||
      disposed ||
      !visible ||
      document.hidden ||
      gl.isContextLost()
    ) {
      return;
    }

    gl.useProgram(program);

    gl.uniform2f(
      uniforms.resolution,
      canvas.width,
      canvas.height
    );

    gl.uniform2f(
      uniforms.imageSize,
      imageWidth,
      imageHeight
    );

    gl.uniform1f(
      uniforms.time,
      reducedMotion ? 0 : elapsed
    );

    gl.uniform1f(
      uniforms.motion,
      reducedMotion ? 0 : 1
    );

    gl.uniform1fv(
      uniforms.hover,
      hoverCurrent
    );

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function render(now) {
    raf = 0;

    if (
      disposed ||
      !ready ||
      !visible ||
      reducedMotion ||
      document.hidden
    ) {
      lastTime = null;
      return;
    }

    const dt = lastTime === null
      ? 0
      : Math.min((now - lastTime) / 1000, 0.05);

    lastTime = now;
    elapsed += dt;

    // 프레임 속도와 무관한 부드러운 lerp
    for (let i = 0; i < 6; i++) {
      const rising = hoverTarget[i] > hoverCurrent[i];

      // 반응은 부드럽게, 사라질 때는 더 천천히
      const speed = rising ? 2.8 : 1.35;
      const lerp = 1 - Math.exp(-dt * speed);

      hoverCurrent[i] +=
        (hoverTarget[i] - hoverCurrent[i]) * lerp;
    }

    draw();

    raf = requestAnimationFrame(render);
  }

  function start() {
    if (
      raf ||
      disposed ||
      !ready ||
      !visible ||
      reducedMotion ||
      document.hidden
    ) {
      return;
    }

    lastTime = null;
    raf = requestAnimationFrame(render);
  }

  function stop() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }

    lastTime = null;
  }

  function onPointerMove(event) {
    if (reducedMotion) return;

    pointerX = event.clientX;
    pointerY = event.clientY;

    updateHoverTarget();
  }

  function onPointerLeave() {
    pointerX = null;
    pointerY = null;

    hoverTarget.fill(0);
  }

  function onPointerUp(event) {
    if (event.pointerType !== "mouse") {
      onPointerLeave();
    }
  }

  function onMotionChange(event) {
    reducedMotion = event.matches;

    if (reducedMotion) {
      stop();

      hoverCurrent.fill(0);
      hoverTarget.fill(0);

      // reduced-motion: 변형 없는 원본 정지 프레임
      draw();
    } else {
      updateHoverTarget();
      start();
    }
  }

  function onVisibilityChange() {
    if (document.hidden) {
      stop();
      onPointerLeave();
    } else if (visible && ready) {
      draw();
      start();
    }
  }

  function onContextLost(event) {
    event.preventDefault();

    stop();

    canvas.style.opacity = "0";
  }

  function onContextRestored() {
    // 복구 시 GPU 리소스 전체 재생성
    destroy();

    canvas.style.opacity = previousOpacity;

    replacementCleanup = initGlow(canvas);
  }

  let replacementCleanup = null;

  const resizeObserver = new ResizeObserver(resize);

  resizeObserver.observe(canvas);

  const intersectionObserver = new IntersectionObserver(
    (entries) => {
      visible = entries.some(
        (entry) => entry.isIntersecting
      );

      if (visible) {
        if (ready) {
          draw();
          start();
        }
      } else {
        stop();
        onPointerLeave();
      }
    },
    {
      root: null,
      rootMargin: "0px",
      threshold: 0,
    }
  );

  intersectionObserver.observe(canvas);

  canvas.addEventListener(
    "pointermove",
    onPointerMove,
    { passive: true }
  );

  canvas.addEventListener(
    "pointerdown",
    onPointerMove,
    { passive: true }
  );

  canvas.addEventListener(
    "pointerleave",
    onPointerLeave
  );

  canvas.addEventListener(
    "pointerup",
    onPointerUp
  );

  canvas.addEventListener(
    "pointercancel",
    onPointerLeave
  );

  canvas.addEventListener(
    "webglcontextlost",
    onContextLost
  );

  canvas.addEventListener(
    "webglcontextrestored",
    onContextRestored
  );

  window.addEventListener(
    "resize",
    resize,
    { passive: true }
  );

  document.addEventListener(
    "visibilitychange",
    onVisibilityChange
  );

  if (motionQuery.addEventListener) {
    motionQuery.addEventListener(
      "change",
      onMotionChange
    );
  } else {
    motionQuery.addListener(onMotionChange);
  }

  const image = new Image();

  image.decoding = "async";

  image.onload = () => {
    if (disposed || gl.isContextLost()) return;

    try {
      imageWidth = image.naturalWidth;
      imageHeight = image.naturalHeight;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);

      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image
      );

      if (gl.getError() !== gl.NO_ERROR) {
        throw new Error("Texture upload failed.");
      }

      ready = true;

      resize();

      canvas.style.opacity = previousOpacity;

      if (visible) {
        draw();
        start();
      }
    } catch (error) {
      console.warn("[glow.js]", error);
      destroy();
      canvas.style.opacity = "0";
    }
  };

  image.onerror = () => {
    console.warn("[glow.js] Image load failed:", IMG_URL);
    destroy();
    canvas.style.opacity = "0";
  };

  image.src = IMG_URL;

  resize();

  // 페이지 전환 및 컴포넌트 제거 시 호출
  function destroy() {
    if (replacementCleanup) {
      replacementCleanup();
      replacementCleanup = null;
    }

    if (disposed) return;

    disposed = true;

    stop();

    resizeObserver.disconnect();
    intersectionObserver.disconnect();

    image.onload = null;
    image.onerror = null;

    canvas.removeEventListener(
      "pointermove",
      onPointerMove
    );

    canvas.removeEventListener(
      "pointerdown",
      onPointerMove
    );

    canvas.removeEventListener(
      "pointerleave",
      onPointerLeave
    );

    canvas.removeEventListener(
      "pointerup",
      onPointerUp
    );

    canvas.removeEventListener(
      "pointercancel",
      onPointerLeave
    );

    canvas.removeEventListener(
      "webglcontextlost",
      onContextLost
    );

    canvas.removeEventListener(
      "webglcontextrestored",
      onContextRestored
    );

    window.removeEventListener("resize", resize);

    document.removeEventListener(
      "visibilitychange",
      onVisibilityChange
    );

    if (motionQuery.removeEventListener) {
      motionQuery.removeEventListener(
        "change",
        onMotionChange
      );
    } else {
      motionQuery.removeListener(onMotionChange);
    }

    if (!gl.isContextLost()) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      releaseGL();
    }

    canvas.style.opacity = previousOpacity;
  }

  return destroy;
}