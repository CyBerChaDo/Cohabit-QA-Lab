(function () {
  "use strict";

  window.initLaunchSpace = function (screen) {
    if (!screen) return;

    var canvas = screen.querySelector(".launch-space");
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "launch-space";
      canvas.setAttribute("aria-hidden", "true");
      screen.insertBefore(canvas, screen.firstChild);
    }

    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var selectedBodyId = null;
    var selectionPulseAt = 0;
    var cameraMode = "god-eye";
    var cameraTarget = 0;
    var cameraBlend = 0;
    var cameraStartedAt = performance.now();
    var observatoryHud = document.createElement("div");
    observatoryHud.className = "observatory-hud";
    observatoryHud.setAttribute("aria-hidden", "true");
    observatoryHud.innerHTML =
      '<div class="observatory-hud-head"><span class="observatory-hud-dot"></span><span>GOD-EYE OBSERVATORY</span><span class="observatory-hud-live">3D / READ ONLY</span></div>' +
      '<div class="observatory-hud-state" data-observatory-hud-state>CALIBRATING SPACE</div>' +
      '<div class="observatory-hud-target" data-observatory-hud-target>LOCAL QA SPACE · NO CONTROLS</div>' +
      '<div class="observatory-hud-legend"><span><i></i>CORE</span><span><i></i>SIGNAL</span><span><i></i>ANOMALY</span></div>';
    screen.appendChild(observatoryHud);

    var selectedBodyName = document.createElement("div");
    selectedBodyName.className = "observatory-focus-readout";
    selectedBodyName.setAttribute("aria-hidden", "true");
    selectedBodyName.innerHTML =
      '<span class="observatory-focus-kicker">FOCUSED SIGNAL</span>' +
      '<strong data-observatory-focus-name>SYSTEM</strong>' +
      '<span data-observatory-focus-status>SELECT A COMPONENT</span>';
    screen.appendChild(selectedBodyName);
    var width = 0;
    var height = 0;
    var dpr = 1;
    var pointerX = 0;
    var pointerY = 0;
    var targetX = 0;
    var targetY = 0;
    var raf = 0;
    var last = performance.now();
    var warpStarted = 0;
    var warpSeen = false;

    var stars = [];
    var liveState = {
      latest: null,
      catalog: null,
      quality: null,
      failures: null,
      target: null
    };
    var bodies = [
      { id:"status",        x:-0.78, y:-0.32, z:0.58, r:10,  hue:156, phase:0.1, speed:0.20 },
      { id:"run",           x:-0.48, y:-0.60, z:0.72, r:13,  hue:215, phase:1.3, speed:0.17 },
      { id:"coverage",      x:0.56,  y:-0.52, z:0.64, r:11,  hue:215, phase:2.6, speed:0.14 },
      { id:"history",       x:0.78,  y:-0.16, z:0.84, r:9,   hue:232, phase:3.7, speed:0.12 },
      { id:"trend",         x:0.56,  y:0.44,  z:0.68, r:12,  hue:230, phase:4.9, speed:0.16 },
      { id:"intelligence",  x:-0.12, y:0.64,  z:0.78, r:13,  hue:267, phase:5.8, speed:0.11 },
      { id:"observatory",   x:0.02,  y:-0.05, z:0.35, r:20,  hue:156, phase:0.7, speed:0.08 },
      { id:"browsers",      x:-0.68, y:0.28,  z:0.76, r:10,  hue:215, phase:1.9, speed:0.15 },
      { id:"environment",   x:-0.38, y:0.06,  z:0.48, r:15,  hue:210, phase:2.9, speed:0.13 },
      { id:"config",        x:0.70,  y:0.26,  z:0.62, r:11,  hue:215, phase:4.0, speed:0.12 },
      { id:"failures",      x:0.16,  y:-0.66, z:0.56, r:12,  hue:25,  phase:4.6, speed:0.18 },
      { id:"first-run",     x:-0.82, y:0.02,  z:0.90, r:8,   hue:267, phase:5.1, speed:0.10 }
    ];
    var observatoryEdges = [
      ["status","run"], ["run","failures"], ["run","coverage"],
      ["coverage","intelligence"], ["history","trend"], ["trend","intelligence"],
      ["intelligence","failures"], ["browsers","environment"], ["environment","config"],
      ["config","run"], ["observatory","status"], ["first-run","run"]
    ];

    function bodyById(id) {
      return bodies.find(function (body) { return body.id === id; }) || null;
    }

    function updateObservatoryHud() {
      var latest = liveState.latest;
      var failures = Array.isArray(liveState.failures) ? liveState.failures.length : 0;
      var quality = liveState.quality;
      var breaches = quality && quality.policy && quality.policy.data &&
        Array.isArray(quality.policy.data.thresholdBreaches)
        ? quality.policy.data.thresholdBreaches.length
        : 0;
      var failed = latest && latest.totals
        ? Number(latest.totals.failed || 0) + Number(latest.totals.timedOut || 0)
        : 0;
      var alert = failed > 0 || breaches > 0 || failures > 0;
      var stateNode = observatoryHud.querySelector("[data-observatory-hud-state]");
      var targetNode = observatoryHud.querySelector("[data-observatory-hud-target]");
      if (stateNode) {
        stateNode.textContent = !latest ? "CALIBRATING SPACE" : alert ? "ANOMALY FIELD DETECTED" : "SPACE STABLE";
        stateNode.dataset.state = !latest ? "empty" : alert ? "attention" : "operational";
      }
      if (targetNode) {
        targetNode.textContent = liveState.target && liveState.target.baseUrlHost
          ? "LOCAL QA SPACE  ·  " + liveState.target.baseUrlHost
          : "LOCAL QA SPACE  ·  READ ONLY";
      }
    }

    function updateFocusReadout() {
      var nameNode = selectedBodyName.querySelector("[data-observatory-focus-name]");
      var statusNode = selectedBodyName.querySelector("[data-observatory-focus-status]");
      var body = bodyById(selectedBodyId);
      if (!body) {
        nameNode.textContent = "SYSTEM";
        statusNode.textContent = "SELECT A COMPONENT";
        return;
      }
      var metric = body.alert ? "ATTENTION SIGNAL" : body.activity > .55 ? "ACTIVE SIGNAL" : "QUIET SIGNAL";
      nameNode.textContent = body.id === "first-run" ? "FIRST RUN" : body.id.toUpperCase().replace(/-/g, " ");
      statusNode.textContent = metric;
    }

    function updateLiveState(data) {
      if (!data || typeof data !== 'object') return;

      liveState.latest = data.latest || null;
      liveState.catalog = data.catalog || null;
      liveState.quality = data.quality || null;
      liveState.failures = data.failures || null;
      liveState.target = data.target || null;

      var latest = liveState.latest;
      var coverage = liveState.catalog;
      var quality = liveState.quality;
      var failures = liveState.failures;

      bodies.forEach(function (body) {
        body.alert = false;
        body.warn = false;
        body.activity = 0.18;
      });

      var status = bodies.find(function (body) { return body.id === 'status'; });
      var run = bodies.find(function (body) { return body.id === 'run'; });
      var coverageBody = bodies.find(function (body) { return body.id === 'coverage'; });
      var intelligence = bodies.find(function (body) { return body.id === 'intelligence'; });
      var historyBody = bodies.find(function (body) { return body.id === 'history'; });
      var trendBody = bodies.find(function (body) { return body.id === 'trend'; });
      var failureBody = bodies.find(function (body) { return body.id === 'failures'; });
      var environment = bodies.find(function (body) { return body.id === 'environment'; });
      var config = bodies.find(function (body) { return body.id === 'config'; });

      if (latest && latest.totals) {
        var failed = Number(latest.totals.failed || 0) + Number(latest.totals.timedOut || 0);
        if (status) {
          status.alert = failed > 0 || Number(latest.policyViolations || 0) > 0;
          status.warn = !status.alert && (!!latest.coverageGap || !!latest.completeness);
          status.activity = status.alert ? 1 : status.warn ? .82 : .55;
        }
        if (run) {
          run.alert = failed > 0;
          run.warn = !run.alert && !!latest.completeness;
          run.activity = run.alert ? 1 : run.warn ? .78 : .7;
        }
      }

      if (coverage) {
        var total = Number(coverage.nonRetiredTotal || 0);
        var automated = Number(coverage.automatedTotal || 0);
        if (coverageBody) {
          coverageBody.activity = total > 0 ? Math.max(.25, Math.min(1, automated / total)) : .25;
          coverageBody.warn = total > 0 && automated / total < 1;
        }
      }

      if (quality && quality.policy && quality.policy.data) {
        var breaches = Array.isArray(quality.policy.data.thresholdBreaches)
          ? quality.policy.data.thresholdBreaches.length
          : 0;
        if (intelligence) {
          intelligence.alert = breaches > 0 || quality.policy.data.rollbackReviewRequired === true;
          intelligence.activity = breaches > 0 ? 1 : .5;
        }
      }

      if (historyBody) {
        var executionCount = liveState.latest && liveState.latest.available
          ? Number((liveState.latest.history && liveState.latest.history.executions) || 0)
          : 0;
        historyBody.activity = Math.max(.28, Math.min(1, executionCount / 12));
      }
      if (trendBody) {
        trendBody.activity = liveState.latest ? .62 : .18;
      }

      if (failureBody && Array.isArray(failures)) {
        failureBody.alert = failures.length > 0;
        failureBody.activity = failures.length > 0 ? 1 : .2;
      }

      if (environment) environment.activity = liveState.target ? .55 : .25;
      if (config) config.activity = liveState.target ? .45 : .25;
      updateObservatoryHud();
      updateFocusReadout();
    }

    window.addEventListener('qa-observatory-state', function (event) {
      updateLiveState(event.detail);
    });

    window.addEventListener('qa-observatory-selection', function (event) {
      selectedBodyId = event.detail && event.detail.id ? event.detail.id : null;
      selectionPulseAt = selectedBodyId ? performance.now() : 0;
      updateFocusReadout();
    });

    window.addEventListener('qa-observatory-camera', function (event) {
      var nextMode = event.detail && event.detail.mode ? event.detail.mode : "god-eye";
      if (nextMode !== "god-eye" && nextMode !== "orbit" && nextMode !== "dive") nextMode = "god-eye";
      cameraMode = nextMode;
      cameraTarget = nextMode === "god-eye" ? 0 : nextMode === "orbit" ? 1 : 2;
      cameraStartedAt = performance.now();
    });

    if (window.__qaObservatoryState) {
      updateLiveState(window.__qaObservatoryState);
    }

    function resize() {
      width = window.innerWidth || 1;
      height = window.innerHeight || 1;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Keep the starfield rich but bounded; the Observatory should stay
      // responsive while the pointer is moving, especially on mobile GPUs.
      var count = Math.min(320, Math.max(150, Math.floor(width * height / 8500)));
      stars = [];
      for (var i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * 2 - 1,
          y: Math.random() * 2 - 1,
          z: 0.04 + Math.random() * 0.96,
          speed: 0.012 + Math.random() * 0.05,
          size: 0.35 + Math.random() * 1.8,
          phase: Math.random() * Math.PI * 2,
          warmth: Math.random() > 0.82
        });
      }
    }

    function onPointer(event) {
      targetX = (event.clientX / Math.max(1, width) - 0.5) * 2;
      targetY = (event.clientY / Math.max(1, height) - 0.5) * 2;
      document.documentElement.style.setProperty('--observatory-light-x', (50 + targetX * 18).toFixed(1) + '%');
      document.documentElement.style.setProperty('--observatory-light-y', (42 + targetY * 16).toFixed(1) + '%');
    }

    function background(t, warp) {
      var cx = width * (0.5 + pointerX * 0.025);
      var cy = height * (0.48 + pointerY * 0.02);
      var radius = Math.max(width, height) * 0.82;

      var g = ctx.createRadialGradient(cx, cy, 0, width * 0.5, height * 0.5, radius);
      g.addColorStop(0, "rgba(26,39,68,1)");
      g.addColorStop(0.28, "rgba(12,20,36,1)");
      g.addColorStop(0.72, "rgba(4,8,16,1)");
      g.addColorStop(1, "rgba(1,3,8,1)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);

      var nebulaA = ctx.createRadialGradient(width * 0.18, height * 0.25, 0, width * 0.18, height * 0.25, width * 0.55);
      nebulaA.addColorStop(0, "rgba(109,162,255,.13)");
      nebulaA.addColorStop(.45, "rgba(109,162,255,.035)");
      nebulaA.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = nebulaA;
      ctx.fillRect(0, 0, width, height);

      var nebulaB = ctx.createRadialGradient(width * 0.76, height * 0.70, 0, width * 0.76, height * 0.70, width * 0.5);
      nebulaB.addColorStop(0, "rgba(183,155,255,.10)");
      nebulaB.addColorStop(.5, "rgba(183,155,255,.025)");
      nebulaB.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = nebulaB;
      ctx.fillRect(0, 0, width, height);

      if (warp > 0) {
        ctx.fillStyle = "rgba(185,215,255," + (0.035 + warp * 0.08) + ")";
        ctx.fillRect(0, 0, width, height);
      }
    }

    function project(x, y, z, cameraX, cameraY, now) {
      var depth = Math.max(0.055, z);
      var scale = 1 / depth;
      var orbitAmount = Math.max(0, Math.min(1, cameraBlend));
      var diveAmount = Math.max(0, Math.min(1, cameraBlend - 1));

      // God-eye is the stable reference frame. Orbit does not rotate the
      // constellation as one block; bodyPosition supplies the independent
      // motion of each world. Mouse movement only adds a restrained parallax.
      var worldX = x - cameraX * 0.055;
      var worldY = y - cameraY * 0.045;
      var worldZ = (1 - z) * 0.72;

      // Dive is a genuine local-space transition: the selected world becomes
      // the visual origin and the rest of the field falls away. There is no
      // repeating pulse or camera spin.
      if (diveAmount > 0.001 && selectedBodyId) {
        var focus = bodyById(selectedBodyId);
        if (focus) {
          worldX = (x - focus.x) * (1 + diveAmount * 2.35);
          worldY = (y - focus.y) * (1 + diveAmount * 2.35);
          worldZ = ((1 - z) * 0.72 - ((1 - focus.z) * 0.72)) * (1 + diveAmount * 0.9);
        }
      }

      var perspective = 1 / Math.max(0.62, 1.02 - worldZ * (0.50 + orbitAmount * 0.05));
      var modeZoom = 1 + diveAmount * 1.15;
      var px = width * 0.5 + (worldX * width * 0.43 * modeZoom);
      var py = height * 0.5 + (worldY * height * 0.40 * modeZoom);
      return { x:px, y:py, scale:scale * perspective * modeZoom, z:depth };
    }

    function drawStars(dt, warp, now) {
      var cameraX = pointerX * 0.10;
      var cameraY = pointerY * 0.07;
      var focalX = width * (0.5 + cameraX * 0.02);
      var focalY = height * (0.5 + cameraY * 0.018);
      var speedBoost = 1 + warp * 28;

      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        var oldZ = s.z;
        if (!reduced) s.z -= s.speed * dt / 1000 * speedBoost;
        if (s.z < 0.025) {
          s.z = 1;
          s.x = Math.random() * 2 - 1;
          s.y = Math.random() * 2 - 1;
        }

        var oldScale = 1 / Math.max(oldZ, .03);
        var scale = 1 / Math.max(s.z, .03);
        var x = focalX + (s.x * width * .48) * scale;
        var y = focalY + (s.y * height * .48) * scale;
        var ox = focalX + (s.x * width * .48) * oldScale;
        var oy = focalY + (s.y * height * .48) * oldScale;

        if (x < -120 || x > width + 120 || y < -120 || y > height + 120) continue;

        var radius = Math.min(3.5, s.size * (.7 + (1 - s.z) * 2.1));
        var alpha = Math.min(.95, .16 + (1 - s.z) * .9);
        alpha *= .75 + Math.sin(now * .001 + s.phase) * .25;

        ctx.beginPath();
        ctx.strokeStyle = s.warmth
          ? "rgba(255,218,170," + alpha * (0.35 + warp * 0.35) + ")"
          : "rgba(205,225,255," + alpha * (0.28 + warp * 0.52) + ")";
        ctx.lineWidth = Math.max(.35, radius * (.25 + warp * .72));
        ctx.moveTo(ox, oy);
        ctx.lineTo(x, y);
        ctx.stroke();

        ctx.beginPath();
        ctx.fillStyle = s.warmth
          ? "rgba(255,224,185," + alpha + ")"
          : "rgba(224,237,255," + alpha + ")";
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function bodyPosition(body, t, warp) {
      // Each world has its own small orbital path. The constellation stays
      // anchored instead of rotating as one rigid sheet.
      var orbitSpeed = cameraMode === "orbit" ? 0.00034 : 0.00012;
      var angle = t * orbitSpeed * (0.72 + body.speed * 1.8) + body.phase;
      var orbitWidth = body.id === "observatory" ? 0.006 : 0.018 + body.r * 0.0009;
      var orbitHeight = orbitWidth * (0.42 + body.speed * 0.45);
      var x = body.x + Math.cos(angle) * orbitWidth;
      var y = body.y + Math.sin(angle) * orbitHeight;
      var z = body.z + Math.sin(angle * 0.71 + body.phase) * 0.012 - warp * (0.55 + body.speed);
      return project(x, y, z, pointerX * 0.035, pointerY * 0.025, t);
    }

    // One camera model drives the visible DOM worlds. The DOM remains the
    // accessible hit/label layer, but its position is now a projection of the
    // same 3D coordinates used by the spatial atmosphere rather than a CSS
    // sheet that is independently scaled per mode.
    var spatialNodes = [];
    var spatialNodeById = Object.create(null);

    function ensureSpatialNodes() {
      if (spatialNodes.length) return;
      var elements = screen.querySelectorAll(".observatory-node[data-node]");
      for (var i = 0; i < elements.length; i++) {
        var el = elements[i];
        var id = el.getAttribute("data-node");
        var body = bodyById(id);
        if (!body) continue;
        // Keep each world anchored to its own XY coordinate. Depth is
        // supplied separately through --node-depth so the parent volume can
        // perform the actual 3D camera transform.
        el.style.left = (50 + body.x * 39) + "%";
        el.style.top = (50 + body.y * 36) + "%";
        var item = {
          id:id,
          el:el,
          body:body,
          orb:el.querySelector(".node-orb")
        };
        spatialNodes.push(item);
        spatialNodeById[id] = item;
      }
    }

    function readOrbitDegrees() {
      var rootStyle = document.documentElement.style;
      var ox = parseFloat(rootStyle.getPropertyValue("--observatory-orbit-x")) || 0;
      var oy = parseFloat(rootStyle.getPropertyValue("--observatory-orbit-y")) || 0;
      return { x: ox * Math.PI / 180, y: oy * Math.PI / 180 };
    }

    function spatialCamera(now) {
      var focus = selectedBodyId ? bodyById(selectedBodyId) : bodyById("observatory");
      var orbit = readOrbitDegrees();
      var mode = cameraMode;
      var yaw = orbit.x;
      var pitch = orbit.y;
      var camera = { x:0, y:0, z:4.8, yaw:yaw, pitch:pitch, focal:1.0 };

      if (mode === "orbit") {
        var angle = now * 0.000045 + yaw;
        var radius = 2.25;
        camera.x = Math.cos(angle) * radius;
        camera.y = Math.sin(angle * .72) * .72;
        camera.z = 3.25 + Math.sin(angle) * .45;
        camera.yaw = -angle + Math.PI;
        camera.pitch = .16 + pitch;
        camera.focal = 1.12;
      } else if (mode === "dive" && focus) {
        camera.x = focus.x * .82;
        camera.y = focus.y * .82;
        camera.z = Math.max(.72, 2.05 - cameraBlend * .92);
        camera.yaw = yaw * .72;
        camera.pitch = pitch * .72;
        camera.focal = 1.3;
      } else {
        camera.x = yaw * .22;
        camera.y = pitch * .16;
      }

      return camera;
    }

    function projectWorldPoint(x, y, z, camera) {
      var dx = x - camera.x;
      var dy = y - camera.y;
      var dz = z - camera.z;

      var cy = Math.cos(camera.yaw);
      var sy = Math.sin(camera.yaw);
      var rx = dx * cy - dz * sy;
      var rz = dx * sy + dz * cy;

      var cp = Math.cos(camera.pitch);
      var sp = Math.sin(camera.pitch);
      var ry = dy * cp - rz * sp;
      rz = dy * sp + rz * cp;

      var depth = Math.max(.22, -rz);
      var perspective = camera.focal / depth;
      return {
        x:rx * perspective,
        y:ry * perspective,
        depth:depth,
        scale:Math.max(.38, Math.min(2.8, perspective * 1.72))
      };
    }

    function applySpatialCamera(now) {
      ensureSpatialNodes();
      if (!spatialNodes.length) return;

      // Do not project each DOM node into screen pixels here. That creates a
      // second camera and flattens the CSS 3D volume. The volume itself is the
      // camera; worlds keep their XY positions and receive only a real Z depth.
      for (var i = 0; i < spatialNodes.length; i++) {
        var item = spatialNodes[i];
        var body = item.body;
        var angle = now * (cameraMode === "orbit" ? 0.00034 : 0.00012) *
          (0.72 + body.speed * 1.8) + body.phase;
        var orbitWidth = body.id === "observatory" ? 0.006 : 0.018 + body.r * 0.0009;
        var orbitHeight = orbitWidth * (0.42 + body.speed * 0.45);
        var depthFactor = 0.35 + body.z * 0.95;
        // Keep section worlds geometrically stable as hit targets. Orbit mode still moves the
        // surrounding space/camera; the clickable worlds themselves must not drift underneath
        // pointer automation or keyboard focus.
        var orbitX = 0;
        var orbitY = 0;
        var orbit = readOrbitDegrees();
        // Pointer/drag movement belongs to the environment, not to the map
        // container. Each world gets its own depth-scaled parallax so the
        // scene feels like space instead of a sheet carrying fixed planets.
        var pointerXDrift = pointerX * 22 * depthFactor + orbit.x * 18 * depthFactor;
        var pointerYDrift = pointerY * 16 * depthFactor + orbit.y * 14 * depthFactor;
        var depth = 42 + body.z * 300;

        if (cameraMode === "dive" && selectedBodyId === body.id) {
          depth += 130 * Math.min(1, Math.max(0, cameraBlend - 1));
        }

        item.el.style.setProperty("--node-depth", depth.toFixed(1) + "px");
        item.el.style.setProperty("--node-drift-x", (orbitX + pointerXDrift).toFixed(2) + "px");
        item.el.style.setProperty("--node-drift-y", (orbitY + pointerYDrift).toFixed(2) + "px");
        item.el.style.zIndex = String(Math.round(100 + body.z * 100));
        item.el.style.opacity = cameraMode === "dive" && selectedBodyId && selectedBodyId !== body.id
          ? ".06"
          : "1";
      }
    }

    function drawGodEyeSpace(t) {
      var cx = width * (0.5 - pointerX * 0.035);
      var cy = height * (0.5 - pointerY * 0.025);
      var tilt = 0.62 + pointerY * 0.06;
      var yaw = pointerX * 0.22;

      ctx.save();
      ctx.globalCompositeOperation = "screen";

      // Deep orbital shells: several planes at different depths make the
      // constellation read as a volume rather than a flat diagram.
      for (var shell = 0; shell < 6; shell++) {
        var depth = 0.28 + shell * 0.13;
        var rx = width * (0.16 + shell * 0.075);
        var ry = height * (0.055 + shell * 0.035);
        var drift = Math.sin(t * 0.00008 + shell * 1.7) * 0.018;
        ctx.save();
        ctx.translate(cx + yaw * width * depth * .12, cy + drift * height);
        ctx.rotate(-.18 + pointerX * .08 + shell * .11);
        ctx.scale(1, tilt);
        ctx.strokeStyle = shell === 2
          ? "rgba(93,224,193,.12)"
          : "rgba(109,162,255," + (.035 + shell * .006) + ")";
        ctx.lineWidth = shell === 2 ? 1.2 : .7;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // A faint vertical depth axis gives the eye a fixed sense of scale.
      var axis = ctx.createLinearGradient(cx, cy - height * .42, cx, cy + height * .42);
      axis.addColorStop(0, "rgba(109,162,255,0)");
      axis.addColorStop(.35, "rgba(109,162,255,.06)");
      axis.addColorStop(.5, "rgba(93,224,193,.18)");
      axis.addColorStop(.65, "rgba(109,162,255,.06)");
      axis.addColorStop(1, "rgba(109,162,255,0)");
      ctx.strokeStyle = axis;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy - height * .42);
      ctx.lineTo(cx, cy + height * .42);
      ctx.stroke();

      // Sparse depth ticks, deliberately abstract rather than dashboard-like.
      for (var tick = 0; tick < 9; tick++) {
        var q = tick / 8;
        var y = cy - height * .36 + q * height * .72;
        var span = width * (.025 + q * .045);
        ctx.strokeStyle = "rgba(154,190,235," + (.035 + (1 - Math.abs(q - .5) * 2) * .04) + ")";
        ctx.beginPath();
        ctx.moveTo(cx - span, y);
        ctx.lineTo(cx + span, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawConnections(t, warp) {
      if (warp > .18) return;
      for (var i = 0; i < observatoryEdges.length; i++) {
        var edge = observatoryEdges[i];
        var a = bodyById(edge[0]);
        var b = bodyById(edge[1]);
        if (!a || !b) continue;
        var pa = bodyPosition(a, t, 0);
        var pb = bodyPosition(b, t, 0);
        var focused = selectedBodyId && (selectedBodyId === a.id || selectedBodyId === b.id);
        var sourceAlert = a.alert || b.alert;
        var sourceWarn = !sourceAlert && (a.warn || b.warn);
        var alpha = focused ? .34 : sourceAlert ? .18 : sourceWarn ? .13 : .075;

        ctx.save();
        ctx.globalAlpha = Math.max(.02, 1 - warp * 2);
        ctx.lineWidth = focused ? 1.8 : 0.8;
        ctx.setLineDash(focused ? [7, 6] : [3, 9]);
        var stroke = sourceAlert ? "255,111,111" : sourceWarn ? "242,181,61" : focused ? "93,224,193" : "109,162,255";
        ctx.strokeStyle = "rgba(" + stroke + "," + alpha + ")";
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
        ctx.setLineDash([]);

        if ((focused || sourceAlert) && !reduced) {
          var pulse = (t * .00016 + i * .17) % 1;
          var px = pa.x + (pb.x - pa.x) * pulse;
          var py = pa.y + (pb.y - pa.y) * pulse;
          var radius = 2.2 + Math.sin(t * .004 + i) * .6;
          ctx.shadowBlur = 0;
          ctx.fillStyle = "rgba(238,243,255,.9)";
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    function drawSelectionPulse(t, warp) {
      if (reduced || warp > .18 || !selectedBodyId || !selectionPulseAt) return;
      var source = bodyById("observatory");
      var target = bodyById(selectedBodyId);
      if (!source || !target) return;
      var elapsed = t - selectionPulseAt;
      if (elapsed < 0 || elapsed > 1100) return;

      var progress = Math.min(1, elapsed / 900);
      var eased = progress * progress * (3 - 2 * progress);
      var sourcePos = bodyPosition(source, t, 0);
      var targetPos = bodyPosition(target, t, 0);
      var dx = targetPos.x - sourcePos.x;
      var dy = targetPos.y - sourcePos.y;
      var length = Math.hypot(dx, dy) || 1;
      var nx = -dy / length;
      var ny = dx / length;
      var packetProgress = Math.min(1, progress * 1.12);
      var px = sourcePos.x + dx * packetProgress;
      var py = sourcePos.y + dy * packetProgress;

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.lineCap = "round";

      var line = ctx.createLinearGradient(sourcePos.x, sourcePos.y, targetPos.x, targetPos.y);
      line.addColorStop(0, "rgba(93,224,193,0)");
      line.addColorStop(Math.max(.05, progress * .72), "rgba(93,224,193," + (.08 + (1 - progress) * .18) + ")");
      line.addColorStop(1, "rgba(109,162,255,0)");
      ctx.strokeStyle = line;
      ctx.lineWidth = 2.2 * (1 - eased * .45);
      ctx.beginPath();
      ctx.moveTo(sourcePos.x, sourcePos.y);
      ctx.lineTo(sourcePos.x + dx * eased, sourcePos.y + dy * eased);
      ctx.stroke();

      var packetSize = 2.5 + (1 - progress) * 2.4;
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(245,252,255,.95)";
      ctx.beginPath();
      ctx.arc(px, py, packetSize, 0, Math.PI * 2);
      ctx.fill();

      if (progress > .72) {
        var ringProgress = (progress - .72) / .28;
        var ringRadius = 7 + ringProgress * 30;
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(93,224,193," + (1 - ringProgress) * .38 + ")";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(targetPos.x, targetPos.y, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawSystemCore(p, rr, t, warp) {
      if (warp > .18) return;
      var latest = liveState.latest;
      var totals = latest && latest.totals ? latest.totals : null;
      var failures = Array.isArray(liveState.failures) ? liveState.failures.length : 0;
      var quality = liveState.quality;
      var breaches = quality && quality.policy && quality.policy.data &&
        Array.isArray(quality.policy.data.thresholdBreaches)
        ? quality.policy.data.thresholdBreaches.length
        : 0;
      var failed = totals ? Number(totals.failed || 0) + Number(totals.timedOut || 0) : 0;
      var coverage = liveState.catalog;
      var coverageGap = coverage && Number(coverage.nonRetiredTotal || 0) > 0 &&
        Number(coverage.automatedTotal || 0) < Number(coverage.nonRetiredTotal || 0);
      var warning = !!(latest && (latest.coverageGap || latest.completeness)) || coverageGap;
      var core = !latest ? "183,155,255" : (failed > 0 || breaches > 0 || failures > 0
        ? "255,111,111"
        : warning ? "242,181,61" : "93,224,193");
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(t * .00008);
      ctx.strokeStyle = "rgba(" + core + ",.32)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(0, 0, rr * 2.35, rr * .58, -.22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(109,162,255,.22)";
      ctx.beginPath();
      ctx.ellipse(0, 0, rr * 2.75, rr * .34, .34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(-t * .00015);
      ctx.strokeStyle = "rgba(183,155,255,.3)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, rr * 1.62, -.75, 1.35);
      ctx.stroke();
      ctx.fillStyle = "rgba(238,243,255,.9)";
      ctx.shadowBlur = 18;
      ctx.shadowColor = "rgba(" + core + ",.65)";
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2.5, rr * .16), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function drawBodies(t, warp) {
      for (var i = 0; i < bodies.length; i++) {
        var b = bodies[i];
        var p = bodyPosition(b, t, warp);
        var activity = typeof b.activity === 'number' ? b.activity : .18;
        var rr = Math.max(4, b.r * Math.min(2.0, p.scale * (.66 + activity * .12)));
        var visible = p.x > -90 && p.x < width + 90 && p.y > -90 && p.y < height + 90;
        if (!visible) continue;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = Math.max(.08, 1 - warp * 1.1);

        // These are distant ambient worlds, not the interactive QA section
        // worlds. Keep them unmistakably smaller and simpler so there is one
        // clear visual language for the selectable section planets.
        if (b.id !== "observatory") {
          var distantR = Math.max(2.2, b.r * Math.min(0.62, p.scale * .22));
          var distantGlow = b.alert ? "255,111,111"
            : b.hue === 156 ? "93,224,193"
            : b.hue === 267 ? "183,155,255"
            : b.hue === 25 ? "255,173,116"
            : "109,162,255";
          var distantHalo = ctx.createRadialGradient(0, 0, 0, 0, 0, distantR * 3.2);
          distantHalo.addColorStop(0, "rgba(" + distantGlow + ",.24)");
          distantHalo.addColorStop(1, "rgba(" + distantGlow + ",0)");
          ctx.fillStyle = distantHalo;
          ctx.beginPath();
          ctx.arc(0, 0, distantR * 3.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = "rgba(" + distantGlow + ",.72)";
          ctx.beginPath();
          ctx.arc(0, 0, distantR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = "rgba(220,235,255,.22)";
          ctx.lineWidth = .6;
          ctx.beginPath();
          ctx.arc(0, 0, distantR * 1.55, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Activity is data-derived: quiet systems remain quiet; attention signals breathe brighter.
        var attentionPulse = b.alert && warp < .22
          ? .68 + Math.sin(t * .006 + b.phase) * .24
          : .18 + activity * .18;
        var haloRadius = rr * (3.2 + attentionPulse * 1.9);

        // Soft halo.
        var halo = ctx.createRadialGradient(0, 0, 0, 0, 0, haloRadius);
        var glow = b.alert ? "255,111,111"
          : b.hue === 156 ? "93,224,193"
          : b.hue === 267 ? "183,155,255"
          : b.hue === 25 ? "255,173,116"
          : "109,162,255";
        halo.addColorStop(0, "rgba(" + glow + ",.34)");
        halo.addColorStop(.45, "rgba(" + glow + ",.10)");
        halo.addColorStop(1, "rgba(" + glow + ",0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
        ctx.fill();

        // Planet body: a clean multi-layer sphere treatment. Keep the core
        // opaque enough to read as a world, then build the light/shadow and
        // atmosphere as separate passes so it does not look like a fuzzy orb.
        var lightX = -rr * .34;
        var lightY = -rr * .38;
        var pg = ctx.createRadialGradient(lightX, lightY, rr * .02, 0, 0, rr * 1.04);
        pg.addColorStop(0, "rgba(255,255,255,.98)");
        pg.addColorStop(.10, "rgba(244,250,255,.98)");
        pg.addColorStop(.27, "rgba(" + glow + ",.98)");
        pg.addColorStop(.62, "rgba(" + glow + ",.82)");
        pg.addColorStop(.82, "rgba(" + glow + ",.52)");
        pg.addColorStop(.95, "rgba(" + glow + ",.20)");
        pg.addColorStop(1, "rgba(" + glow + ",.04)");
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(0, 0, rr, 0, Math.PI * 2);
        ctx.fill();

        // Soft terminator: darken only the far hemisphere, never the whole
        // planet. This gives a stable spherical read without pixel-heavy noise.
        var shade = ctx.createRadialGradient(rr * .48, rr * .12, rr * .12, rr * .18, rr * .08, rr * 1.12);
        shade.addColorStop(0, "rgba(0,4,14,0)");
        shade.addColorStop(.58, "rgba(0,4,14,.05)");
        shade.addColorStop(.82, "rgba(0,4,14,.22)");
        shade.addColorStop(1, "rgba(0,4,14,.58)");
        ctx.fillStyle = shade;
        ctx.beginPath();
        ctx.arc(0, 0, rr, 0, Math.PI * 2);
        ctx.fill();

        // Fine surface bands are sparse and curved, not a noisy texture.
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, rr * .985, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = .18;
        for (var band = -2; band <= 2; band++) {
          ctx.strokeStyle = band % 2 ? "rgba(255,255,255,.55)" : "rgba(2,10,28,.42)";
          ctx.lineWidth = Math.max(.45, rr * .018);
          ctx.beginPath();
          ctx.ellipse(rr * .08, band * rr * .23, rr * .92, rr * (.055 + Math.abs(band) * .008), band * .06, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        // Thin atmospheric rim — crisp enough to survive small planet sizes.
        ctx.strokeStyle = "rgba(225,244,255,.56)";
        ctx.lineWidth = Math.max(.7, rr * .026);
        ctx.beginPath();
        ctx.arc(-rr * .06, -rr * .04, rr * .965, -2.72, -.24);
        ctx.stroke();

        if (warp < .22) {
          ctx.save();
          ctx.globalCompositeOperation = "screen";
          ctx.strokeStyle = "rgba(238,247,255,.18)";
          ctx.lineWidth = Math.max(.6, rr * .045);
          ctx.beginPath();
          ctx.arc(-rr * .12, -rr * .08, rr * .78, -1.05, .25);
          ctx.stroke();
          ctx.strokeStyle = "rgba(" + glow + ",.18)";
          ctx.lineWidth = Math.max(.45, rr * .035);
          var surfaceTurn = t * (cameraMode === "orbit" ? .00032 : .00011) * (0.8 + b.speed * 1.4) + b.phase;
          ctx.beginPath();
          ctx.ellipse(0, -rr * .18, rr * .78, rr * .24, -.18 + surfaceTurn * .34, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.ellipse(0, rr * .28, rr * .68, rr * .18, .18 - surfaceTurn * .27, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        if (b.alert && warp < .22) {
          ctx.strokeStyle = "rgba(255,111,111," + (0.28 + attentionPulse * 0.42) + ")";
          ctx.lineWidth = 1.2 + attentionPulse;
          ctx.beginPath();
          ctx.arc(0, 0, rr * (1.45 + attentionPulse * .18), 0, Math.PI * 2);
          ctx.stroke();
        }

        if (warp < .22) {
          // Orbit rings belong to the observatory view, not the jump.
          ctx.strokeStyle = "rgba(" + glow + ",.22)";
          ctx.lineWidth = Math.max(.7, rr * .08);
          var ringTurn = t * (cameraMode === "orbit" ? .00028 : .00008) * (0.8 + b.speed);
          ctx.beginPath();
          ctx.ellipse(0, 0, rr * 1.9, rr * .48, .3 + b.phase * .2 + ringTurn, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          // During the jump each QA component becomes a forward-moving signal.
          var trail = Math.min(width, height) * (.018 + warp * .13) * (1 + b.speed);
          var tg = ctx.createLinearGradient(-trail, 0, rr, 0);
          tg.addColorStop(0, "rgba(" + glow + ",0)");
          tg.addColorStop(.72, "rgba(" + glow + "," + (.10 + warp * .22) + ")");
          tg.addColorStop(1, "rgba(255,255,255,.45)");
          ctx.fillStyle = tg;
          ctx.fillRect(-trail, -Math.max(1, rr * .10), trail + rr, Math.max(2, rr * .20));
        }

        ctx.restore();
        if (b.id === "observatory") drawSystemCore(p, rr, t, warp);
      }
    }

    function drawWarpCorridor(now, warp) {
      if (warp <= 0) return;

      var cx = width * (0.5 + pointerX * .025);
      var cy = height * (0.5 + pointerY * .018);
      var horizon = height * .5;
      var strength = Math.min(1, warp * 1.12);

      ctx.save();
      ctx.globalCompositeOperation = "screen";

      // Perspective tunnel: horizontal decks + vertical rails recede to a single
      // vanishing point. This deliberately avoids a radial/circular flash.
      var decks = 13;
      for (var d = 0; d < decks; d++) {
        var q = d / decks;
        var depth = Math.pow(q, 1.8);
        var halfW = width * (.035 + depth * .78);
        var y = horizon + (d % 2 ? 1 : -1) * height * (.025 + depth * .44);
        ctx.strokeStyle = d % 3 === 0
          ? "rgba(93,224,193," + (.055 + strength * .15) + ")"
          : "rgba(180,215,255," + (.018 + strength * .07) + ")";
        ctx.lineWidth = .7 + depth * 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - halfW, y);
        ctx.lineTo(cx + halfW, y);
        ctx.stroke();
      }

      var rails = 18;
      for (var r = 0; r < rails; r++) {
        var side = r / (rails - 1) * 2 - 1;
        var edgeX = cx + side * width * .98;
        ctx.strokeStyle = r % 5 === 0
          ? "rgba(109,162,255," + (.06 + strength * .18) + ")"
          : "rgba(190,220,255," + (.015 + strength * .06) + ")";
        ctx.lineWidth = r % 5 === 0 ? 1.5 + strength : .65;
        ctx.beginPath();
        ctx.moveTo(cx + side * width * .015, cy);
        ctx.lineTo(edgeX, height * (.12 + (r % 3) * .12));
        ctx.stroke();
      }

      // Long forward streaks: each travels toward the camera from the same
      // vanishing point, creating depth without a circular portal.
      var streaks = 58;
      for (var i = 0; i < streaks; i++) {
        var seed = i * 19.173;
        var angle = Math.sin(seed * 1.7) * .92;
        var vertical = Math.cos(seed * 2.1) * .82;
        var near = .18 + ((i * 37) % 100) / 100 * .76;
        var far = Math.max(.05, near - (.035 + strength * .13));
        var xNear = cx + angle * width * near;
        var yNear = cy + vertical * height * near;
        var xFar = cx + angle * width * far;
        var yFar = cy + vertical * height * far;
        ctx.strokeStyle = i % 9 === 0
          ? "rgba(93,224,193," + (.10 + strength * .32) + ")"
          : "rgba(215,232,255," + (.025 + strength * .14) + ")";
        ctx.lineWidth = i % 9 === 0 ? 1.4 + strength * 1.8 : .5 + strength;
        ctx.beginPath();
        ctx.moveTo(xFar, yFar);
        ctx.lineTo(xNear, yNear);
        ctx.stroke();
      }

      // The jump ends on a narrow spatial gate rather than a circular flash.
      if (warp > .72) {
        var gate = (warp - .72) / .28;
        var gateWidth = width * (.012 + (1 - gate) * .22);
        var grad = ctx.createLinearGradient(cx - gateWidth, 0, cx + gateWidth, 0);
        grad.addColorStop(0, "rgba(255,255,255,0)");
        grad.addColorStop(.42, "rgba(93,224,193," + (gate * .08) + ")");
        grad.addColorStop(.49, "rgba(255,255,255," + (gate * .76) + ")");
        grad.addColorStop(.51, "rgba(255,255,255," + (gate * .76) + ")");
        grad.addColorStop(.58, "rgba(109,162,255," + (gate * .12) + ")");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      ctx.restore();
    }

    // High-fidelity component worlds: Three.js renders the actual spheres while
    // the existing DOM nodes remain the accessible hit targets and labels.
    var threeReady = false;
    var threeRenderer = null;
    var threeScene = null;
    var threeCamera = null;
    var threePlanets = [];
    var threeLinks = [];
    var threeCanvas = null;
    var threeLastLayout = 0;
    var threeCameraInitialized = false;
    var threeState = "idle";
    var threeError = null;

    function createPlanetMaps(THREE, body, index) {
      // Higher-resolution maps keep the planet surfaces crisp instead of
      // reading like low-resolution painted sprites.
      var width = 512;
      var height = 256;
      var canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      var ctx2d = canvas.getContext("2d");
      if (!ctx2d) return { colorMap:null, bumpMap:null };

      var palette = {
        status:[78,194,164], run:[78,126,214], coverage:[71,128,220], history:[105,133,214],
        trend:[86,111,215], intelligence:[151,113,226], observatory:[78,194,164],
        browsers:[66,128,214], environment:[70,157,207], config:[69,125,213],
        failures:[222,111,70], "first-run":[148,116,224]
      };
      var base = palette[body.id] || [78,126,214];
      var seed = (index + 1) * 17.173 + body.phase * 9.31;
      function noise(x, y) {
        var s = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
        return s - Math.floor(s);
      }
      var image = ctx2d.createImageData(width, height);
      var bump = document.createElement("canvas");
      bump.width = width;
      bump.height = height;
      var bumpCtx = bump.getContext("2d");
      if (!bumpCtx) return { colorMap:null, bumpMap:null };
      var bumpImage = bumpCtx.createImageData(width, height);

      for (var y = 0; y < height; y++) {
        for (var x = 0; x < width; x++) {
          var i = (y * width + x) * 4;
          var nx = x / width;
          var ny = y / height;
          var n1 = noise(Math.floor(nx * 13), Math.floor(ny * 7));
          var n2 = noise(Math.floor(nx * 31), Math.floor(ny * 17));
          var band = Math.sin((ny * 8 + n1 * 1.6 + seed) * Math.PI);
          var terrain = n1 * .58 + n2 * .42;
          var light = .72 + band * .11 + terrain * .22;
          var r = Math.max(0, Math.min(255, base[0] * light));
          var g = Math.max(0, Math.min(255, base[1] * light));
          var b = Math.max(0, Math.min(255, base[2] * light));

          if (terrain > .72) {
            var mineral = .78 + (terrain - .72) * 1.7;
            r = Math.min(255, r * (1.05 + mineral * .2));
            g = Math.min(255, g * (1.0 + mineral * .14));
            b = Math.min(255, b * (0.9 + mineral * .1));
          }
          if (body.id === "failures" && terrain > .62) {
            r = Math.min(255, r * 1.2);
            g *= .78;
            b *= .72;
          }
          if (body.id === "intelligence" && terrain > .7) {
            r = Math.min(255, r * 1.12);
            b = Math.min(255, b * 1.1);
          }

          image.data[i] = r;
          image.data[i + 1] = g;
          image.data[i + 2] = b;
          image.data[i + 3] = 255;

          var h = Math.round(60 + terrain * 165 + Math.abs(band) * 24);
          bumpImage.data[i] = h;
          bumpImage.data[i + 1] = h;
          bumpImage.data[i + 2] = h;
          bumpImage.data[i + 3] = 255;
        }
      }

      ctx2d.putImageData(image, 0, 0);
      bumpCtx.putImageData(bumpImage, 0, 0);

      var colorMap = new THREE.CanvasTexture(canvas);
      colorMap.colorSpace = THREE.SRGBColorSpace;
      colorMap.anisotropy = 4;
      colorMap.wrapS = THREE.RepeatWrapping;
      colorMap.wrapT = THREE.ClampToEdgeWrapping;

      var bumpMap = new THREE.CanvasTexture(bump);
      bumpMap.wrapS = THREE.RepeatWrapping;
      bumpMap.wrapT = THREE.ClampToEdgeWrapping;
      bumpMap.anisotropy = 4;

      return { colorMap:colorMap, bumpMap:bumpMap };
    }

    function createPlanetGeometry(THREE, body, index, hex) {
      // The planet is geometry-first: terrain, relief and surface colour are
      // derived from 3D vertices. No billboard, sprite or flat image is used.
      var geometry = new THREE.IcosahedronGeometry(1, 5);
      var position = geometry.attributes.position;
      var colors = new Float32Array(position.count * 3);
      var base = new THREE.Color(hex);
      var low = base.clone().multiplyScalar(.28);
      var mid = base.clone().multiplyScalar(.72);
      var high = base.clone().lerp(new THREE.Color(0xddeeff), .32);
      var seed = (index + 1) * 19.731 + body.phase * 11.47;

      function noise3(x, y, z, frequency) {
        return (
          Math.sin((x * 3.17 + y * 5.93 + z * 7.21 + seed) * frequency) +
          Math.sin((x * 8.41 - y * 2.71 + z * 4.37 + seed * 1.7) * frequency * 1.91) +
          Math.sin((x * 5.17 + y * 9.13 - z * 3.61 + seed * .37) * frequency * 3.07)
        ) / 3;
      }

      for (var i = 0; i < position.count; i++) {
        var x = position.getX(i);
        var y = position.getY(i);
        var z = position.getZ(i);
        var n1 = noise3(x, y, z, 1.15);
        var n2 = noise3(x, y, z, 2.7);
        var n3 = noise3(x, y, z, 5.8);
        var terrain = n1 * .58 + n2 * .29 + n3 * .13;

        // Add a handful of deterministic crater fields. These are geometric
        // depressions, not painted circles, so the lighting catches their
        // rims as the planet turns.
        var crater = 0;
        for (var ci = 0; ci < 5; ci++) {
          var ca = seed * .17 + ci * 2.41;
          var cx = Math.sin(ca * 1.7);
          var cy = Math.sin(ca * 2.3) * .72;
          var cz = Math.cos(ca * 1.3);
          var clen = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
          cx /= clen; cy /= clen; cz /= clen;
          var dot = x * cx + y * cy + z * cz;
          if (dot > .86) {
            var craterT = Math.min(1, (dot - .86) / .14);
            crater -= (1 - craterT) * .055;
            if (craterT < .28) crater += craterT * .045;
          }
        }

        var latitude = Math.abs(y);
        var relief = terrain * .12 + Math.max(0, terrain - .34) * .065 + crater;
        var scale = 1 + relief;
        position.setXYZ(i, x * scale, y * scale, z * scale);

        var c;
        if (latitude > .78 && terrain > .05) {
          c = high.clone().lerp(new THREE.Color(0xffffff), Math.min(.72, (latitude - .78) * 3.5));
        } else if (terrain < -.16) {
          c = low.clone().lerp(mid, Math.max(0, (terrain + .8) / .64));
        } else if (terrain > .34) {
          c = mid.clone().lerp(high, Math.min(1, (terrain - .34) / .5));
        } else {
          c = low.clone().lerp(mid, Math.max(0, (terrain + .16) / .5));
        }

        if (body.id === "failures") {
          c.r = Math.min(1, c.r * 1.35);
          c.g *= .72;
          c.b *= .68;
        }
        if (body.id === "intelligence") {
          c.b = Math.min(1, c.b * 1.18);
          c.r = Math.min(1, c.r * 1.08);
        }

        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }

      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      return geometry;
    }

    function initThreeWorlds() {
      // 3D is a visual requirement of the Observatory, not an optional motion
      // effect. Reduced-motion mode may slow animation, but it must never
      // silently replace real spherical component worlds with flat CSS orbs.
      if (threeReady || threeState === "loading" || threeState === "error") return;
      threeState = "loading";
      var mapState = screen.querySelector(".observatory-map");
      if (mapState) {
        mapState.classList.remove("three-worlds-error");
        mapState.classList.add("three-worlds-loading");
        mapState.dataset.threeState = "loading";
      }
      import("/three.module.js?v=qa-observatory-3d-2").then(function (THREE) {
        if (!screen.isConnected) return;

        threeCanvas = document.createElement("canvas");
        threeCanvas.className = "observatory-3d-worlds";
        threeCanvas.setAttribute("aria-hidden", "true");
        // Keep the WebGL surface as a direct child of the Observatory map.
        // The DOM volume has its own CSS 3D transforms; putting a WebGL canvas
        // inside that transformed subtree can make GPU output disappear or be
        // clipped by nested perspective/overflow stacking contexts.
        var observatoryMap = screen.querySelector(".observatory-map");
        if (!observatoryMap) throw new Error("Observatory map unavailable for 3D renderer");
        observatoryMap.appendChild(threeCanvas);
        threeCanvas.style.position = "absolute";
        threeCanvas.style.inset = "0";
        threeCanvas.style.width = "100%";
        threeCanvas.style.height = "100%";
        threeCanvas.style.zIndex = "4";
        threeCanvas.style.pointerEvents = "none";

        var webgl2 = threeCanvas.getContext("webgl2", { antialias:true, alpha:true });
        if (!webgl2) throw new Error("WebGL2 unavailable in this browser");
        threeRenderer = new THREE.WebGLRenderer({
          canvas: threeCanvas,
          context: webgl2,
          alpha: true,
          antialias: true,
          premultipliedAlpha: false,
          powerPreference: "high-performance",
          precision: "highp",
          failIfMajorPerformanceCaveat: false
        });
        threeRenderer.debug.checkShaderErrors = true;
        threeRenderer.setPixelRatio(Math.min(2.5, window.devicePixelRatio || 1));
        threeRenderer.outputColorSpace = THREE.SRGBColorSpace;
        threeRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        threeRenderer.toneMappingExposure = 1.0;
        threeRenderer.shadowMap.enabled = true;
        threeRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
        threeRenderer.setClearColor(0x000000, 0);

        threeScene = new THREE.Scene();
        // The camera is deliberately fixed. The Observatory's existing spatial
        // motion stays intact; Three.js is responsible only for making each
        // component a genuinely spherical 3D world.
        threeCamera = new THREE.PerspectiveCamera(50, Math.max(1, width) / Math.max(1, height), 1, 5000);
        threeCamera.position.set(width * .5, height * .5, Math.max(width, height) * 1.35);
        threeCamera.lookAt(width * .5, height * .5, 0);

        // Deliberately directional lighting: a bright key and restrained fill
        // create a readable terminator and strong curvature on every world.
        var hemi = new THREE.HemisphereLight(0x8fb9ff, 0x010208, .16);
        threeScene.add(hemi);
        var sun = new THREE.DirectionalLight(0xffffff, 5.8);
        sun.position.set(-520, -260, 760);
        sun.target.position.set(0, 0, 0);
        sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        threeScene.add(sun);
        threeScene.add(sun.target);
        var fill = new THREE.PointLight(0x7aaeff, .28, 1400);
        fill.position.set(420, 180, 620);
        threeScene.add(fill);
        var rim = new THREE.PointLight(0x5de0c1, 1.35, 1200);
        rim.position.set(-420, 160, -420);
        threeScene.add(rim);

        // A known-good unlit sphere proves the WebGL path before the richer
        // planet materials are allowed to become the visible layer. It is
        // removed immediately after the first successful frame.
        var threeProbe = new THREE.Mesh(
          new THREE.SphereGeometry(46, 48, 32),
          new THREE.MeshBasicMaterial({ color:0x5de0c1 })
        );
        threeProbe.position.set(width * .5, height * .5, 160);
        threeScene.add(threeProbe);
        threeScene.userData.probe = threeProbe;

        var palette = {
          status:0x5de0c1, run:0x6da2ff, coverage:0x6da2ff, history:0x8aa9ff,
          trend:0x718fff, intelligence:0xb79bff, observatory:0x5de0c1,
          browsers:0x6da2ff, environment:0x59a9d8, config:0x6da2ff,
          failures:0xff8f6b, "first-run":0xb79bff
        };

        bodies.forEach(function (body, index) {
          var group = new THREE.Group();
          // Geometry-first planet: the terrain is part of the mesh and the
          // colours live on the vertices. There is no wrapped sprite texture
          // responsible for the planet's identity.
          var geometry = createPlanetGeometry(
            THREE,
            body,
            index,
            palette[body.id] || 0x6da2ff
          );
          var material = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: .72,
            metalness: .015,
            flatShading: false
          });
          var sphere = new THREE.Mesh(geometry, material);
          sphere.castShadow = true;
          sphere.receiveShadow = true;
          group.add(sphere);

          var cloudMaterial = new THREE.MeshPhysicalMaterial({
            color: 0xe8f7ff,
            transparent: true,
            opacity: .045,
            roughness: .88,
            depthWrite: false
          });
          var cloud = new THREE.Mesh(new THREE.SphereGeometry(1.008, 96, 64), cloudMaterial);
          cloud.scale.setScalar(1.035);
          group.add(cloud);

          var atmosphere = new THREE.Mesh(
            new THREE.SphereGeometry(1, 64, 48),
            new THREE.MeshBasicMaterial({
              color: palette[body.id] || 0x6da2ff,
              transparent: true,
              opacity: .055,
              side: THREE.BackSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          atmosphere.scale.setScalar(1.14);
          group.add(atmosphere);

          var ring = new THREE.Mesh(
            new THREE.TorusGeometry(1.28, .022, 12, 128),
            new THREE.MeshBasicMaterial({
              color: palette[body.id] || 0x6da2ff,
              transparent: true,
              opacity: body.id === "observatory" ? .16 : .07,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          ring.rotation.set(.84 + index * .09, .34 + index * .13, index * .21);
          group.add(ring);

          var moon = new THREE.Mesh(
            new THREE.SphereGeometry(.085, 24, 16),
            new THREE.MeshStandardMaterial({
              color: 0xdbe8f5,
              roughness: .68,
              metalness: .02
            })
          );
          moon.userData.orbitOffset = index * .73;
          group.add(moon);

          group.userData.body = body;
          group.userData.sphere = sphere;
          group.userData.cloud = cloud;
          group.userData.atmosphere = atmosphere;
          group.userData.ring = ring;
          group.userData.moon = moon;
          threeScene.add(group);
          threePlanets.push(group);
        });

        var linkMaterial = new THREE.LineBasicMaterial({
          color:0x6da2ff,
          transparent:true,
          opacity:.13,
          depthWrite:false,
          blending:THREE.AdditiveBlending
        });
        observatoryEdges.forEach(function (edge) {
          var positions = new Float32Array(6);
          var geometry = new THREE.BufferGeometry();
          geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
          var line = new THREE.Line(geometry, linkMaterial);
          line.userData.edge = edge;
          threeScene.add(line);
          threeLinks.push(line);
        });

        resizeThreeWorlds();
        threeState = "constructed";
        threeReady = true;
        layoutThreeWorlds(performance.now());
      }).catch(function (error) {
        threeState = "error";
        threeError = error;
        var map = screen.querySelector(".observatory-map");
        if (map) {
          map.classList.remove("three-worlds-loading", "three-worlds-ready");
          map.classList.add("three-worlds-error");
          map.dataset.threeState = "error";
          map.dataset.threeError = String(error && error.message || error).slice(0, 180);
        }
        console.error("Observatory 3D renderer failed:", error);
      });
    }

    function resizeThreeWorlds() {
      if (!threeRenderer || !threeCamera) return;
      var map = screen.querySelector(".observatory-map");
      var volume = screen.querySelector(".observatory-volume");
      if (!map) return;
      var source = map;
      width = Math.max(1, source.clientWidth);
      height = Math.max(1, source.clientHeight);
      threeRenderer.setSize(width, height, false);
      threeCamera.aspect = width / Math.max(1, height);
      // Keep the Three.js world centered at the camera origin. The old
      // screen-space camera made the planets tiny because their scale was
      // measured in pixels while the camera sat far beyond that coordinate space.
      threeCamera.position.set(0, 0, Math.max(width, height) * 1.05);
      threeCamera.lookAt(0, 0, 0);
      threeCamera.updateProjectionMatrix();
    }

    function updateThreeCamera(now, mapRect) {
      if (!threeCamera) return;

      var orbit = readOrbitDegrees();
      var focus = selectedBodyId ? bodyById(selectedBodyId) : bodyById("observatory");
      var span = Math.max(mapRect.width, mapRect.height);
      var goalX = 0;
      var goalY = 0;
      var goalZ = span * 1.05;
      var lookX = 0;
      var lookY = 0;
      var lookZ = 0;

      if (cameraMode === "orbit") {
        var angle = now * 0.000055 + orbit.x;
        var radius = span * .82;
        goalX = Math.sin(angle) * radius;
        goalY = Math.sin(angle * .71 + orbit.y) * radius * .22;
        goalZ = radius * 1.08 + Math.cos(angle) * radius * .12;
      } else if (cameraMode === "dive" && focus) {
        lookX = focus.x * mapRect.width * .39;
        lookY = -focus.y * mapRect.height * .36;
        lookZ = focus.z * 520;
        var diveDistance = Math.max(190, span * .24);
        var diveAngle = orbit.x + .38;
        goalX = lookX + Math.sin(diveAngle) * diveDistance;
        goalY = lookY - Math.sin(orbit.y) * diveDistance * .35;
        goalZ = lookZ + Math.cos(diveAngle) * diveDistance;
      } else {
        goalX = orbit.x * 180;
        goalY = -orbit.y * 130;
      }

      var ease = reduced ? .18 : .075;
      threeCamera.position.x += (goalX - threeCamera.position.x) * ease;
      threeCamera.position.y += (goalY - threeCamera.position.y) * ease;
      threeCamera.position.z += (goalZ - threeCamera.position.z) * ease;
      threeCamera.lookAt(lookX, lookY, lookZ);
      threeCamera.updateMatrixWorld();
    }

    function layoutThreeWorlds(now) {
      if (!threeReady || !threeRenderer || !threeScene || !threeCamera) return;
      if (now - threeLastLayout < 24) return;
      threeLastLayout = now;

      var map = screen.querySelector(".observatory-map");
      var volume = screen.querySelector(".observatory-volume");
      if (!map) return;
      var source = volume || map;
      var mapRect = { width:Math.max(1, map.clientWidth), height:Math.max(1, map.clientHeight) };

      // Keep the Observatory's existing constellation layout. Three.js only
      // replaces the flat orb graphics with actual lit spherical meshes.
      threePlanets.forEach(function (planet) {
        var body = planet.userData.body;
        var node = screen.querySelector('.observatory-node[data-node="' + body.id + '"]');
        var orb = node && node.querySelector(".node-orb");
        if (!orb) return;

        // Three.js uses a centered world; the map dimensions only define
        // the constellation's horizontal/vertical spread.
        var worldX = body.x * mapRect.width * .39;
        var worldY = -body.y * mapRect.height * .36;
        var worldZ = body.z * 520;
        planet.position.set(worldX, worldY, worldZ);

        // These are actual SphereGeometry meshes; radius is deliberately
        // generous so the spherical lighting and surface relief are visible.
        // Make the actual spherical body dominate the presentation; rings
        // and atmosphere are secondary details, never the planet itself.
        var radius = Math.max(64, body.r * 5.8);
        var selected = selectedBodyId === body.id;
        planet.scale.setScalar(radius * (selected ? 1.12 : 1));

        var spin = now * (.00012 + body.speed * .00008);
        planet.userData.sphere.rotation.y = spin + body.phase;
        planet.userData.sphere.rotation.x = Math.sin(spin * .63 + body.phase) * .18;
        planet.userData.sphere.rotation.z = Math.sin(spin * .37 + body.phase) * .045;
        planet.userData.cloud.rotation.y = -spin * .72 + body.phase * .4;
        planet.userData.cloud.rotation.x = .10 + Math.sin(spin) * .04;
        planet.userData.atmosphere.rotation.y = spin * .2;
        planet.userData.ring.rotation.z = now * (.00006 + body.speed * .000025) + body.phase;

        var moonAngle = now * (.00018 + body.speed * .00008) + (planet.userData.moon.userData.orbitOffset || 0);
        planet.userData.moon.position.set(
          Math.cos(moonAngle) * 1.62,
          Math.sin(moonAngle * .7) * .34,
          Math.sin(moonAngle) * 1.62
        );
        planet.userData.moon.scale.setScalar(.13);

        // Keep atmosphere/rings subordinate to the solid body. Their old
        // opacity values washed the surface into glowing flat discs.
        planet.userData.atmosphere.material.opacity = selected ? .055 : .025;
        planet.userData.ring.material.opacity = selected ? .18 : (body.id === "observatory" ? .12 : .055);
      });

      updateThreeCamera(now, mapRect);

      // The same 3D spheres now travel with the existing Observatory volume,
      // while the actual Three.js camera supplies the depth change for each mode.
      threeLinks.forEach(function (line) {
        var edge = line.userData.edge;
        var a = bodyById(edge[0]);
        var b = bodyById(edge[1]);
        if (!a || !b) return;
        var positions = line.geometry.attributes.position.array;
        positions[0] = a.x * mapRect.width * .39;
        positions[1] = -a.y * mapRect.height * .36;
        positions[2] = a.z * 520;
        positions[3] = b.x * mapRect.width * .39;
        positions[4] = -b.y * mapRect.height * .36;
        positions[5] = b.z * 520;
        line.geometry.attributes.position.needsUpdate = true;
      });

      try {
        threeRenderer.render(threeScene, threeCamera);
        var gl = threeRenderer.getContext();
        var probe = threeScene.userData.probe;
        var probeVisible = !!probe && probe.visible;
        if (probeVisible && threeRenderer.info.render.calls > 0) {
          threeScene.remove(probe);
          probe.geometry.dispose();
          probe.material.dispose();
        }
        if (threeState !== "ready") {
          threeState = "ready";
          var readyMap = screen.querySelector(".observatory-map");
          if (readyMap) {
            readyMap.classList.remove("three-worlds-loading", "three-worlds-error");
            readyMap.classList.add("three-worlds-ready");
            readyMap.dataset.threeState = "ready";
            readyMap.dataset.threeEngine = "three.js-webgl2";
            readyMap.dataset.threeCalls = String(threeRenderer.info.render.calls);
            readyMap.dataset.threeTriangles = String(threeRenderer.info.render.triangles);
            readyMap.dataset.threeCanvas = threeCanvas.width + "x" + threeCanvas.height;
            readyMap.dataset.threeContext = gl && gl.getParameter ? String(gl.getParameter(gl.VERSION) || "") : "";
          }
        }
      } catch (error) {
        threeReady = false;
        threeState="error";
        threeError=error;
        var errorMap=screen.querySelector(".observatory-map");
        if(errorMap){
          errorMap.classList.remove("three-worlds-ready","three-worlds-loading");
          errorMap.classList.add("three-worlds-error");
          errorMap.dataset.threeState="error";
          errorMap.dataset.threeError=String(error && error.message || error).slice(0,180);
        }
        console.error("Observatory 3D frame failed:",error);
      }
    }

    function frame(now) {
      var dt = Math.min(45, now - last);
      last = now;

      if (!reduced) {
        // Frame-rate independent smoothing keeps pointer/camera motion equally
        // responsive on 60/90/120Hz displays without the old floaty lag.
        var pointerEase = 1 - Math.exp(-dt / 68);
        pointerX += (targetX - pointerX) * pointerEase;
        pointerY += (targetY - pointerY) * pointerEase;
      } else {
        pointerX = 0;
        pointerY = 0;
      }

      var isWarp = screen.classList.contains("launch-warp");
      if (isWarp && !warpSeen) {
        warpSeen = true;
        warpStarted = now;
      }
      if (!isWarp) {
        warpSeen = false;
        warpStarted = 0;
      }

      var warp = 0;
      if (isWarp && warpStarted) {
        var elapsed = Math.max(0, now - warpStarted);
        warp = Math.min(1, elapsed / 2300);
        warp = warp * warp * (3 - 2 * warp);
      }

      document.documentElement.style.setProperty("--launch-x", pointerX.toFixed(3));
      document.documentElement.style.setProperty("--launch-y", pointerY.toFixed(3));

      // Camera mode is a soft state change, not a pulsing animation.
      var cameraEase = reduced ? 1 : 1 - Math.exp(-dt / 150);
      cameraBlend += (cameraTarget - cameraBlend) * cameraEase;
      if (Math.abs(cameraTarget - cameraBlend) < 0.001) cameraBlend = cameraTarget;

      background(now, warp);
      drawStars(dt, warp, now);

      if (!isWarp) {
        // Lightweight Observatory renderer: the 2D spatial field owns the
        // visible worlds for now. The heavier Three.js experiment stays
        // dormant so it cannot compete with the camera or cause GPU jank.
        applySpatialCamera(now);
        drawBodies(now, 0);
        drawConnections(now, 0);
        drawGodEyeSpace(now);
      } else {
        drawBodies(now, warp);
        drawWarpCorridor(now, warp);
      }

      raf = requestAnimationFrame(frame);
    }

    function restart() {
      cancelAnimationFrame(raf);
      last = performance.now();
      warpStarted = 0;
      warpSeen = false;
      pointerX = 0;
      pointerY = 0;
      targetX = 0;
      targetY = 0;
      resize();
      raf = requestAnimationFrame(frame);
    }

    window.restartLaunchSpace = restart;
    resize();
    window.addEventListener("resize", function () {
      resize();
      resizeThreeWorlds();
    }, { passive: true });
    screen.addEventListener("pointermove", onPointer, { passive: true });
    raf = requestAnimationFrame(frame);

    screen.addEventListener("launchclose", function () {
      cancelAnimationFrame(raf);
      warpStarted = 0;
      warpSeen = false;
    });
  };
}());
