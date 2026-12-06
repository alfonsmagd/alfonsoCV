'use strict';

const avatarJoint = {
    hips: 0, chest: 1, head: 2,
    leftArm: 3, leftElbow: 4, leftHand: 5,
    rightArm: 6, rightElbow: 7, rightHand: 8,
    leftHip: 9, leftKnee: 10, leftFoot: 11,
    rightHip: 12, rightKnee: 13, rightFoot: 14,
};

// Pivots measured in the centered OBJ after it is normalized to 2.3 units.
const avatarBones = [
    { parent: -1, pivot: [0, -.22, -.04] },
    { parent: avatarJoint.hips, pivot: [0, .26, -.04] },
    { parent: avatarJoint.chest, pivot: [.025, .75, -.025] },
    { parent: avatarJoint.chest, pivot: [.22, .57, -.06] },
    { parent: avatarJoint.leftArm, pivot: [.34, .34, -.03] },
    { parent: avatarJoint.leftElbow, pivot: [.385, .08, .08] },
    { parent: avatarJoint.chest, pivot: [-.22, .57, -.06] },
    { parent: avatarJoint.rightArm, pivot: [-.34, .34, -.03] },
    { parent: avatarJoint.rightElbow, pivot: [-.385, .08, .08] },
    { parent: avatarJoint.hips, pivot: [.13, -.23, -.025] },
    { parent: avatarJoint.leftHip, pivot: [.17, -.66, -.08] },
    { parent: avatarJoint.leftKnee, pivot: [.20, -1.03, -.10] },
    { parent: avatarJoint.hips, pivot: [-.13, -.23, -.025] },
    { parent: avatarJoint.rightHip, pivot: [-.17, -.66, -.08] },
    { parent: avatarJoint.rightKnee, pivot: [-.20, -1.03, -.10] },
];

function avatarSmoothstep(min, max, value) {
    const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
    return t * t * (3 - 2 * t);
}

function buildAvatarWeights(positions) {
    const joints = new Float32Array(positions.length / 3 * 4);
    const weights = new Float32Array(joints.length);
    const amounts = new Float32Array(avatarBones.length);
    const ranked = new Array(avatarBones.length);
    for (let vertex = 0; vertex < positions.length / 3; vertex++) {
        const x = positions[vertex * 3];
        const y = positions[vertex * 3 + 1];
        const positiveSide = x >= 0;
        amounts.fill(0);

        // Below the armpits, the scan has a narrow gap between each arm and the torso.
        const armLane = positiveSide ? .282 : .285 - .65 * Math.max(0, Math.min(.37, y) - .245);
        const isolatedArm = avatarSmoothstep(armLane - .0015, armLane + .0015, Math.abs(x))
            * avatarSmoothstep(-.23, -.21, y);
        const shoulderLane = .27 - .06 * avatarSmoothstep(.40, .61, y);
        const shoulder = avatarSmoothstep(shoulderLane - .035, shoulderLane + .035, Math.abs(x))
            * (1 - avatarSmoothstep(.60, .74, y));
        const shoulderBlend = avatarSmoothstep(.34, .48, y);
        const arm = isolatedArm + (shoulder - isolatedArm) * shoulderBlend;
        const forearm = 1 - avatarSmoothstep(.28, .40, y);
        const hand = 1 - avatarSmoothstep(.015, .125, y);
        const upperArm = positiveSide ? avatarJoint.leftArm : avatarJoint.rightArm;
        amounts[upperArm] = arm * (1 - forearm);
        amounts[upperArm + 1] = arm * forearm * (1 - hand);
        amounts[upperArm + 2] = arm * forearm * hand;

        const leg = (1 - arm) * (1 - avatarSmoothstep(-.43, -.23, y));
        const lowerLeg = 1 - avatarSmoothstep(-.75, -.56, y);
        const foot = 1 - avatarSmoothstep(-1.09, -.96, y);
        const leftLeg = avatarSmoothstep(-.065, .065, x);
        amounts[avatarJoint.leftHip] = leg * leftLeg * (1 - lowerLeg);
        amounts[avatarJoint.leftKnee] = leg * leftLeg * lowerLeg * (1 - foot);
        amounts[avatarJoint.leftFoot] = leg * leftLeg * lowerLeg * foot;
        amounts[avatarJoint.rightHip] = leg * (1 - leftLeg) * (1 - lowerLeg);
        amounts[avatarJoint.rightKnee] = leg * (1 - leftLeg) * lowerLeg * (1 - foot);
        amounts[avatarJoint.rightFoot] = leg * (1 - leftLeg) * lowerLeg * foot;

        const body = 1 - arm - leg;
        const head = body * avatarSmoothstep(.70, .83, y);
        const chest = (body - head) * avatarSmoothstep(-.18, .16, y);
        amounts[avatarJoint.head] = head;
        amounts[avatarJoint.chest] = chest;
        amounts[avatarJoint.hips] = body - head - chest;

        for (let i = 0; i < ranked.length; i++) ranked[i] = i;
        ranked.sort((a, b) => amounts[b] - amounts[a]);
        const total = amounts[ranked[0]] + amounts[ranked[1]] + amounts[ranked[2]] + amounts[ranked[3]];
        for (let i = 0; i < 4; i++) {
            joints[vertex * 4 + i] = ranked[i];
            weights[vertex * 4 + i] = amounts[ranked[i]] / total;
        }
    }
    return { joints, weights };
}

// Rotate about a joint in bind space. The translation is pivot - R * pivot.
function writeAvatarJointTransform(out, pivot, pitch, yaw, roll) {
    const sx = Math.sin(pitch), cx = Math.cos(pitch);
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const sz = Math.sin(roll), cz = Math.cos(roll);
    out[0] = cz * cy;
    out[1] = sz * cy;
    out[2] = -sy;
    out[4] = cz * sy * sx - sz * cx;
    out[5] = sz * sy * sx + cz * cx;
    out[6] = cy * sx;
    out[8] = cz * sy * cx + sz * sx;
    out[9] = sz * sy * cx - cz * sx;
    out[10] = cy * cx;
    for (let row = 0; row < 3; row++) {
        out[12 + row] = pivot[row] - out[row] * pivot[0] - out[4 + row] * pivot[1] - out[8 + row] * pivot[2];
    }
    out[3] = out[7] = out[11] = 0;
    out[15] = 1;
}

function createAvatarRig(positions) {
    const { joints, weights } = buildAvatarWeights(positions);
    const palette = new Float32Array(avatarBones.length * 16);
    const local = new Float32Array(16);
    const bindPose = new Float32Array(palette.length);
    for (let i = 0; i < bindPose.length; i += 16) {
        bindPose[i] = bindPose[i + 5] = bindPose[i + 10] = bindPose[i + 15] = 1;
    }

    function poseJoint(index, pitch, yaw, roll, amplitude) {
        const { parent, pivot } = avatarBones[index];
        const destination = index * 16;
        writeAvatarJointTransform(local, pivot, pitch * amplitude, yaw * amplitude, roll * amplitude);
        if (parent < 0) {
            palette.set(local, destination);
            return;
        }

        // Parent skin transform followed by this joint's rotation in bind space.
        const ancestor = parent * 16;
        for (let col = 0; col < 16; col += 4) {
            for (let row = 0; row < 4; row++) {
                palette[destination + col + row] = palette[ancestor + row] * local[col]
                    + palette[ancestor + 4 + row] * local[col + 1]
                    + palette[ancestor + 8 + row] * local[col + 2]
                    + palette[ancestor + 12 + row] * local[col + 3];
            }
        }
    }

    function dance(progress) {
        const beat = progress * 5 * Math.PI * 2;
        const sway = Math.sin(beat);
        const bounce = Math.cos(beat * 2);
        const amplitude = avatarSmoothstep(0, .09, progress) * (1 - avatarSmoothstep(.84, 1, progress));
        poseJoint(avatarJoint.hips, .04 * bounce, .13 * sway, -.07 * sway, amplitude);
        poseJoint(avatarJoint.chest, -.05 * bounce, -.22 * sway, .23 * sway, amplitude);
        poseJoint(avatarJoint.head, .13 * Math.sin(beat * 2 - .8), .14 * Math.cos(beat), -.14 * sway, amplitude);

        function poseSide(arm, hip, sign) {
            const step = Math.max(0, sign * sway);
            poseJoint(arm, -.22 + .31 * sign * sway, -.10 * sign, sign * (.42 + .24 * sign * sway), amplitude);
            poseJoint(arm + 1, -.40 - .44 * step, .15 * sign, .12 * sign, amplitude);
            poseJoint(arm + 2, .20 * bounce, 0, -.10 * sign * sway, amplitude);
            poseJoint(hip, -.26 * step + .05, .06 * sign * sway, sign * (.06 + .15 * step), amplitude);
            poseJoint(hip + 1, .34 * step, 0, 0, amplitude);
            poseJoint(hip + 2, -.15 * step, 0, .035 * sign, amplitude);
        }
        poseSide(avatarJoint.leftArm, avatarJoint.leftHip, 1);
        poseSide(avatarJoint.rightArm, avatarJoint.rightHip, -1);
        return palette;
    }

    return { joints, weights, bindPose, dance };
}
