'use strict';

// Keep navigation useful even when the 3D portrait is unavailable.
const links = [...document.querySelectorAll('.nav-link')];
const sections = [...document.querySelectorAll('main > section[id]')];
let navigationFrame = 0;
function updateNavigation() {
    navigationFrame = 0;
    const marker = window.innerWidth <= 700 ? 150 : 170;
    let current = sections[0];
    for (const section of sections) {
        if (section.getBoundingClientRect().top <= marker) current = section;
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        current = sections[sections.length - 1];
    }
    const activeSection = current.dataset.nav || `#${current.id}`;
    for (const link of links) {
        const active = link.hash === activeSection;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
    }
}
window.addEventListener('scroll', () => {
    if (!navigationFrame) navigationFrame = requestAnimationFrame(updateNavigation);
}, { passive: true });
window.addEventListener('resize', updateNavigation);
updateNavigation();
document.getElementById('year').textContent = new Date().getFullYear();

function initCursorParticles() {
    const layer = document.getElementById('cursor-particles');
    const desktopPointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    // iPadOS can report a Mac user agent and a fine pointer with a trackpad.
    const mobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!layer || mobileDevice) return;
    const context = layer.getContext('2d');
    if (!context) return;

    let frame = 0;
    let active = false;
    let opacity = 0;
    let targetX = 0, targetY = 0;
    let centerX = 0, centerY = 0;
    let previousTime = null;

    function stop() {
        cancelAnimationFrame(frame);
        frame = 0;
        active = false;
        opacity = 0;
        previousTime = null;
        layer.hidden = true;
    }

    function draw(now) {
        const elapsed = previousTime === null ? 16 : Math.min(50, now - previousTime);
        previousTime = now;
        const follow = 1 - Math.exp(-elapsed / 85);
        centerX += (targetX - centerX) * follow;
        centerY += (targetY - centerY) * follow;
        opacity += ((active ? 1 : 0) - opacity) * follow;
        if (!active && opacity < .02) {
            stop();
            return;
        }

        const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
        const width = Math.round(layer.clientWidth * ratio);
        const height = Math.round(layer.clientHeight * ratio);
        if (layer.width !== width || layer.height !== height) {
            layer.width = width;
            layer.height = height;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width / ratio, height / ratio);
        context.fillStyle = '#b3e8e2';
        const count = 18;
        for (let i = 0; i < count; i++) {
            const angle = now * (.0011 + (i % 3) * .00035) + i * 2 * Math.PI / count;
            const radius = 23 + (i % 6) * 11;
            const depth = (Math.sin(angle) + 1) / 2;
            const x = centerX + Math.cos(angle) * radius - (targetX - centerX) * (i % 4) * .14;
            const y = centerY + Math.sin(angle) * radius * .72 - (targetY - centerY) * (i % 4) * .14;
            context.globalAlpha = opacity * (.36 + depth * .52);
            context.beginPath();
            context.arc(x, y, 1 + depth * 1.6, 0, 2 * Math.PI);
            context.fill();
        }
        frame = requestAnimationFrame(draw);
    }

    window.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse') {
            active = false;
            return;
        }
        if (!desktopPointer.matches || reducedMotion.matches || document.hidden) return;
        targetX = event.clientX;
        targetY = event.clientY;
        active = true;
        if (frame) return;
        centerX = targetX;
        centerY = targetY;
        layer.hidden = false;
        frame = requestAnimationFrame(draw);
    }, { passive: true });

    document.documentElement.addEventListener('pointerleave', () => { active = false; });
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    desktopPointer.addEventListener('change', stop);
    reducedMotion.addEventListener('change', stop);
}

initCursorParticles();

async function initPortrait() {
    const canvas = document.getElementById('webglCanvas');
    const status = document.getElementById('avatar-status');
    const hint = document.getElementById('avatar-hint');
    const actions = document.getElementById('avatar-actions');
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
    const showError = message => {
        status.textContent = message;
        status.hidden = false;
        hint.textContent = 'Alfonso Mateos · 3D portrait';
        if (actions) actions.hidden = true;
        canvas.removeAttribute('tabindex');
        canvas.style.cursor = 'default';
    };
    if (!gl) {
        showError('The 3D portrait is not available in this browser.');
        return;
    }
    let ready = false;
    let contextLost = false;
    let frame = 0;
    let program;
    let texture;
    const buffers = [];
    function shader(type, source) {
        const result = gl.createShader(type);
        gl.shaderSource(result, source);
        gl.compileShader(result);
        if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) {
            const message = gl.getShaderInfoLog(result);
            gl.deleteShader(result);
            throw new Error(message);
        }
        return result;
    }
    canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        contextLost = true;
        ready = false;
        cancelAnimationFrame(frame);
        frame = 0;
        showError('The 3D view was interrupted. Reload the page to restore it.');
    });
    try {
        const vertex = shader(gl.VERTEX_SHADER, `
            attribute vec3 a_position;
            attribute vec3 a_normal;
            attribute vec2 a_uv;
            attribute vec4 a_jointIndices;
            attribute vec4 a_jointWeights;
            uniform mat4 u_bones[${avatarBones.length}];
            uniform vec2 u_rotation;
            uniform vec2 u_offset;
            uniform mat4 u_projection;
            varying vec3 v_normal;
            varying vec2 v_uv;
            void main() {
                float cx = cos(u_rotation.x), sx = sin(u_rotation.x);
                float cy = cos(u_rotation.y), sy = sin(u_rotation.y);
                mat3 rx = mat3(1.,0.,0., 0.,cx,sx, 0.,-sx,cx);
                mat3 ry = mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy);
                mat3 rotation = rx * ry;
                mat4 skin =
                    u_bones[int(a_jointIndices.x)] * a_jointWeights.x +
                    u_bones[int(a_jointIndices.y)] * a_jointWeights.y +
                    u_bones[int(a_jointIndices.z)] * a_jointWeights.z +
                    u_bones[int(a_jointIndices.w)] * a_jointWeights.w;
                vec3 position = rotation * (skin * vec4(a_position, 1.)).xyz;
                position.y += u_offset.x;
                position.z -= 3.65 + u_offset.y;
                gl_Position = u_projection * vec4(position, 1.);
                v_normal = rotation * (skin * vec4(a_normal, 0.)).xyz;
                v_uv = a_uv;
            }
        `);
        const fragment = shader(gl.FRAGMENT_SHADER, `
            precision mediump float;
            uniform sampler2D u_texture;
            uniform vec3 u_lightDirection;
            uniform vec3 u_lightColor;
            uniform vec3 u_fillColor;
            uniform float u_lightIntensity;
            varying vec3 v_normal;
            varying vec2 v_uv;
            void main() {
                vec3 tex = texture2D(u_texture, v_uv).rgb;
                float grey = dot(tex, vec3(.299, .587, .114));
                vec3 base = mix(vec3(grey), tex, .12);
                vec3 n = normalize(v_normal);
                float diffuse = max(dot(n, normalize(u_lightDirection)), 0.);
                vec3 fillDirection = normalize(vec3(-u_lightDirection.x, .25, .7));
                float fill = max(dot(n, fillDirection), 0.) * .18;
                float rim = pow(1. - abs(n.z), 3.) * .08;
                vec3 lighting = vec3(.40) + u_lightColor * diffuse * u_lightIntensity + u_fillColor * fill;
                gl_FragColor = vec4(base * lighting + u_fillColor * rim, 1.);
            }
        `);
        program = gl.createProgram();
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

        // Relative URLs work at /, /index.html and GitHub Pages /alfonsoCV/.
        const model = await new OBJLoader().loadOBJ(new URL('assets/model3D/avatar_final_refined_texturized.obj', document.baseURI));
        if (!model || !model.vertexCount) throw new Error('The portrait has no geometry.');
        texture = await loadTexture(gl, new URL('assets/model3D/avatar_final_refined_color.png', document.baseURI));
        if (contextLost) return;
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < model.positions.length; i++) {
            min[i % 3] = Math.min(min[i % 3], model.positions[i]);
            max[i % 3] = Math.max(max[i % 3], model.positions[i]);
        }
        const center = min.map((value, i) => (value + max[i]) / 2);
        const size = Math.max(...max.map((value, i) => value - min[i]));
        if (!Number.isFinite(size) || size <= 0) throw new Error('Invalid portrait dimensions.');
        for (let i = 0; i < model.positions.length; i++) {
            model.positions[i] = (model.positions[i] - center[i % 3]) * 2.3 / size;
        }
        const rig = createAvatarRig(model.positions);
        gl.useProgram(program);
        const attributes = [
            ['a_position', model.positions, 3],
            ['a_normal', model.normals, 3],
            ['a_uv', model.uvs, 2],
            ['a_jointIndices', rig.joints, 4],
            ['a_jointWeights', rig.weights, 4],
        ];
        for (const [name, data, size] of attributes) {
            const buffer = gl.createBuffer();
            buffers.push(buffer);
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
            const location = gl.getAttribLocation(program, name);
            gl.enableVertexAttribArray(location);
            gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(gl.getUniformLocation(program, 'u_texture'), 0);
        const boneLocation = gl.getUniformLocation(program, 'u_bones[0]');
        gl.uniformMatrix4fv(boneLocation, false, rig.bindPose);
        let dancing = false;
        const actionDurations = { dance: 5400, jump: 800, spin: 1000 };
        const rotationLocation = gl.getUniformLocation(program, 'u_rotation');
        const offsetLocation = gl.getUniformLocation(program, 'u_offset');
        const projectionLocation = gl.getUniformLocation(program, 'u_projection');
        const lightDirectionLocation = gl.getUniformLocation(program, 'u_lightDirection');
        const lightColorLocation = gl.getUniformLocation(program, 'u_lightColor');
        const fillColorLocation = gl.getUniformLocation(program, 'u_fillColor');
        const lightIntensityLocation = gl.getUniformLocation(program, 'u_lightIntensity');
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const neutralLighting = [-.4, .7, 1, 1, 1, 1, .57, .79, .80, .65];
        let lightCurrent = [...neutralLighting];
        let lightFrom = [...neutralLighting], lightTarget = [...neutralLighting];
        let lightStart = -Infinity, lastLightChange = -Infinity;
        let canvasVisible = true;
        const lightPalette = [[.25, .95, 1], [1, .55, .25], [.75, .35, 1], [.35, .6, 1], [1, .4, .65]];

        function changeLighting(previousYaw, previousPitch, reset = false) {
            const now = performance.now();
            if (reset || reducedMotion.matches) {
                lightTarget = [...neutralLighting];
            } else {
                if (now - lastLightChange < 550) return;
                const keyColor = lightPalette[Math.floor(Math.random() * lightPalette.length)];
                const fillColor = lightPalette[Math.floor(Math.random() * lightPalette.length)];
                lightTarget = [Math.random() * 4 - 2, .05 + Math.random() * 1.3, .35 + Math.random(),
                    ...keyColor, ...fillColor, .85 + Math.random() * .45];
            }
            lastLightChange = now;
            lightFrom = [...lightCurrent];
            lightStart = now;
        }
        let yaw = 0, pitch = 0;
        let action = null;
        actions?.addEventListener('click', event => {
            const button = event.target.closest('button[data-avatar-action]');
            if (!button || !ready || reducedMotion.matches || action) return;
            action = { type: button.dataset.avatarAction, start: performance.now() };
            requestRender();
        });
        let pointer = null, previousX = 0, previousY = 0;
        function render(now = performance.now()) {
            frame = 0;
            if (!ready || contextLost || document.hidden || !canvasVisible) return;
            if (!reducedMotion.matches && now - lastLightChange >= 550) changeLighting();
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
            const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
            gl.viewport(0, 0, width, height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.DEPTH_TEST);
            // Fit narrower canvases without cropping the portrait.
            const f = 1 / Math.tan(Math.PI / 8) * Math.min(1, width / height);
            gl.uniformMatrix4fv(projectionLocation, false, new Float32Array([
                f / (width / height),0,0,0, 0,f,0,0,
                0,0,-1.002,-1, 0,0,-.2002,0
            ]));
            let lift = 0, pullback = 0, turn = 0, tilt = 0;
            if (action) {
                const duration = actionDurations[action.type];
                const progress = Math.max(0, Math.min(1, (now - action.start) / duration));
                if (progress === 1) {
                    action = null;
                } else if (action.type === 'dance') {
                    const amplitude = avatarSmoothstep(0, .09, progress) * (1 - avatarSmoothstep(.84, 1, progress));
                    lift = .07 * Math.pow(Math.sin(progress * Math.PI * 10), 2) * amplitude;
                    pullback = .18 * amplitude;
                    gl.uniformMatrix4fv(boneLocation, false, rig.dance(progress));
                    dancing = true;
                } else if (action.type === 'jump') {
                    // Brief anticipation, a parabolic jump, then a soft landing.
                    if (progress < .18) {
                        lift = -.12 * Math.sin(Math.PI * progress / .18);
                    } else if (progress < .84) {
                        const flight = (progress - .18) / .66;
                        lift = .7 * 4 * flight * (1 - flight);
                    } else {
                        lift = -.09 * Math.sin(Math.PI * (progress - .84) / .16);
                    }
                    tilt = -.14 * Math.sin(2 * Math.PI * progress);
                    pullback = Math.max(0, lift) * 1.5;
                } else {
                    const eased = progress * progress * (3 - 2 * progress);
                    turn = 2 * Math.PI * eased;
                    pullback = .35 * Math.sin(Math.PI * progress);
                }
            }
            if (dancing && action?.type !== 'dance') {
                gl.uniformMatrix4fv(boneLocation, false, rig.bindPose);
                dancing = false;
            }
            gl.uniform2f(rotationLocation, pitch + tilt, yaw + turn);
            gl.uniform2f(offsetLocation, lift, pullback);
            const blend = reducedMotion.matches ? 1 : Math.max(0, Math.min(1, (now - lightStart) / 320));
            const eased = blend * blend * (3 - 2 * blend);
            lightCurrent = lightTarget.map((value, i) => lightFrom[i] + (value - lightFrom[i]) * eased);
            gl.uniform3fv(lightDirectionLocation, lightCurrent.slice(0, 3));
            gl.uniform3fv(lightColorLocation, lightCurrent.slice(3, 6));
            gl.uniform3fv(fillColorLocation, lightCurrent.slice(6, 9));
            gl.uniform1f(lightIntensityLocation, lightCurrent[9]);
            // OBJLoader expands every triangle: drawArrays avoids 16-bit index overflow.
            gl.drawArrays(gl.TRIANGLES, 0, model.vertexCount);
            // Keep the lighting moving while the portrait is visible.
            if (!reducedMotion.matches) requestRender();
        }
        function requestRender() {
            if (ready && !frame && !document.hidden) frame = requestAnimationFrame(render);
        }
        canvas.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0 || !ready) return;
            pointer = event.pointerId;
            previousX = event.clientX;
            previousY = event.clientY;
            canvas.setPointerCapture(pointer);
        });
        canvas.addEventListener('pointermove', event => {
            if (event.pointerId !== pointer) return;
            const previousYaw = yaw, previousPitch = pitch;
            yaw += (event.clientX - previousX) * .009;
            // Horizontal touch dragging rotates; vertical gestures still scroll the page.
            if (event.pointerType !== 'touch') pitch = Math.max(-.65, Math.min(.65, pitch + (event.clientY - previousY) * .006));
            previousX = event.clientX;
            previousY = event.clientY;
            changeLighting(previousYaw, previousPitch);
            requestRender();
        });
        function stopDrag(event) {
            if (event.pointerId !== pointer) return;
            if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
            pointer = null;
        }
        for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(event, stopDrag);
        canvas.addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(event.key)) return;
            event.preventDefault();
            const previousYaw = yaw, previousPitch = pitch;
            if (event.key === 'ArrowLeft') yaw -= .12;
            if (event.key === 'ArrowRight') yaw += .12;
            if (event.key === 'ArrowUp') pitch = Math.max(-.65, pitch - .08);
            if (event.key === 'ArrowDown') pitch = Math.min(.65, pitch + .08);
            if (event.key === 'Home') yaw = pitch = 0;
            changeLighting(previousYaw, previousPitch, event.key === 'Home');
            requestRender();
        });
        new ResizeObserver(requestRender).observe(canvas);
        document.addEventListener('visibilitychange', requestRender);
        new IntersectionObserver(entries => {
            canvasVisible = entries[0].isIntersecting;
            if (canvasVisible) requestRender();
        }).observe(canvas);
        reducedMotion.addEventListener('change', () => {
            action = null;
            if (actions && ready) actions.hidden = reducedMotion.matches;
            changeLighting(0, 0, true);
            requestRender();
        });
        ready = true;
        status.hidden = true;
        if (actions) actions.hidden = reducedMotion.matches;
        render();
    } catch (error) {
        ready = false;
        buffers.forEach(buffer => gl.deleteBuffer(buffer));
        if (texture) gl.deleteTexture(texture);
        if (program) gl.deleteProgram(program);
        showError('The 3D portrait could not be loaded. Please reload to try again.');
        console.error('Portrait:', error);
    }
}
const portraitViewer = document.getElementById('webgl-test');
if (portraitViewer && 'IntersectionObserver' in window) {
    const portraitObserver = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        portraitObserver.disconnect();
        initPortrait();
    }, { rootMargin: '350px' });
    portraitObserver.observe(portraitViewer);
} else if (portraitViewer) {
    initPortrait();
}

const printButton = document.getElementById('print-cv');
if (printButton) {
    printButton.hidden = false;
    printButton.addEventListener('click', () => window.print());
}
