/**
 * Procedurally generates a dramatic strong-perspective 3D scene on Canvas
 * (a sunlit architectural perspective tunnel/corridor with an express bullet train
 * & hovering drone nose projecting sharply out toward the viewer) so users can test
 * Depth Anything V2 + SplitDepth 3D pop-out in one click without uploading an external photo.
 */
export async function generatePerspectiveDemoFile(): Promise<File> {
  const width = 1440;
  const height = 960;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法生成内置演示图');
  }

  // Vanishing point on the left-center horizon for strong monocular depth cues
  const vpX = width * 0.26;
  const vpY = height * 0.46;

  // 1. Distant sky & atmospheric horizon glow
  const skyGrad = ctx.createLinearGradient(0, 0, 0, vpY + 60);
  skyGrad.addColorStop(0, '#0f172a');
  skyGrad.addColorStop(0.55, '#1e3a5f');
  skyGrad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, vpY + 40);

  // Distant mountain / city silhouette near horizon
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(0, vpY + 10);
  const skyline = [
    [0, -18],
    [90, -45],
    [160, -28],
    [230, -64],
    [310, -22],
    [410, -48],
    [520, -30],
    [660, -72],
    [790, -35],
    [940, -55],
    [1120, -26],
    [1300, -42],
    [1440, -20],
  ];
  for (const [sx, dy] of skyline) {
    ctx.lineTo(sx, vpY + dy);
  }
  ctx.lineTo(width, vpY + 20);
  ctx.closePath();
  ctx.fill();

  // 2. Receding ground plane with strong linear perspective grid & railway corridor
  const groundGrad = ctx.createLinearGradient(0, vpY, 0, height);
  groundGrad.addColorStop(0, '#334155');
  groundGrad.addColorStop(0.35, '#1e293b');
  groundGrad.addColorStop(1, '#0b1120');
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, vpY, width, height - vpY);

  // Architectural ceiling / overpass canopy on top receding to vanishing point
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.lineTo(width, height * 0.22);
  ctx.lineTo(vpX, vpY - 38);
  ctx.lineTo(0, height * 0.16);
  ctx.closePath();
  const roofGrad = ctx.createLinearGradient(0, 0, 0, vpY);
  roofGrad.addColorStop(0, '#090d16');
  roofGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = roofGrad;
  ctx.fill();

  // Perspective ceiling ribs & side pillars (huge monocular depth cue for ViT!)
  for (let i = 1; i <= 9; i++) {
    const t = Math.pow(i / 9, 1.85);
    const px = vpX + (width * 1.05 - vpX) * t;
    const topY = (vpY - 38) * (1 - t);
    const botY = vpY + (height - vpY) * t;
    const pillarW = Math.max(2, 34 * t);

    ctx.fillStyle = `rgba(15, 23, 42, ${(0.35 + 0.55 * t).toFixed(2)})`;
    ctx.fillRect(px - pillarW / 2, topY, pillarW, botY - topY);

    // Warm light strip on pillar inner face
    ctx.fillStyle = `rgba(251, 191, 36, ${(0.18 + 0.45 * t).toFixed(2)})`;
    ctx.fillRect(px - pillarW / 2, topY + 8, Math.max(1.5, pillarW * 0.18), (botY - topY) * 0.65);
  }
  ctx.restore();

  // Perspective ground lines radiating from (vpX, vpY)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, vpY, width, height - vpY);
  ctx.clip();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  for (let angle = -1.35; angle <= 1.45; angle += 0.18) {
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(vpX, vpY);
    ctx.lineTo(vpX + Math.sin(angle) * 2000, vpY + Math.cos(angle) * 1400);
    ctx.stroke();
  }

  // Horizontal perspective sleepers (exponentially spaced toward foreground)
  for (let i = 1; i <= 18; i++) {
    const t = Math.pow(i / 18, 2.3);
    const y = vpY + (height - vpY) * t;
    ctx.strokeStyle = `rgba(203, 213, 225, ${(0.08 + t * 0.28).toFixed(3)})`;
    ctx.lineWidth = 1 + t * 3.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Foreground Hero Object: Aerodynamic High-Speed Bullet Train / Maglev Nose
  // sweeping from distant vanishing point (vpX, vpY) right across 33% & 66% toward the viewer!
  ctx.save();

  // Contact shadow on ground beneath train nose
  const shadowGrad = ctx.createRadialGradient(
    width * 0.62,
    height * 0.84,
    30,
    width * 0.6,
    height * 0.84,
    520,
  );
  shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  shadowGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.35)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(width * 0.6, height * 0.85, 520, 105, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Main fuselage body receding from right-center foreground back toward (vpX, vpY)
  ctx.beginPath();
  ctx.moveTo(vpX + 25, vpY + 6); // distant tail near vanishing point
  ctx.quadraticCurveTo(width * 0.48, height * 0.31, width * 0.74, height * 0.34);
  // Swept aerodynamic nose cone projecting close to camera at x ~ 84%
  ctx.bezierCurveTo(
    width * 0.89,
    height * 0.36,
    width * 0.94,
    height * 0.56,
    width * 0.86,
    height * 0.72,
  );
  ctx.quadraticCurveTo(width * 0.72, height * 0.81, width * 0.48, height * 0.74);
  ctx.lineTo(vpX + 22, vpY + 26);
  ctx.closePath();

  const hullGrad = ctx.createLinearGradient(width * 0.45, height * 0.28, width * 0.82, height * 0.78);
  hullGrad.addColorStop(0, '#f8fafc');
  hullGrad.addColorStop(0.38, '#e2e8f0');
  hullGrad.addColorStop(0.7, '#94a3b8');
  hullGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = hullGrad;
  ctx.fill();

  // Vivid cyan-blue aerodynamic racing stripe along the fuselage
  ctx.beginPath();
  ctx.moveTo(vpX + 26, vpY + 15);
  ctx.quadraticCurveTo(width * 0.52, height * 0.48, width * 0.88, height * 0.57);
  ctx.quadraticCurveTo(width * 0.87, height * 0.64, width * 0.83, height * 0.66);
  ctx.quadraticCurveTo(width * 0.5, height * 0.56, vpX + 24, vpY + 20);
  ctx.closePath();
  const stripeGrad = ctx.createLinearGradient(vpX, vpY, width * 0.88, height * 0.62);
  stripeGrad.addColorStop(0, '#0284c7');
  stripeGrad.addColorStop(0.6, '#0ea5e9');
  stripeGrad.addColorStop(1, '#38bdf8');
  ctx.fillStyle = stripeGrad;
  ctx.fill();

  // Panoramic dark glass cockpit windshield on the near nose
  ctx.beginPath();
  ctx.moveTo(width * 0.56, height * 0.39);
  ctx.quadraticCurveTo(width * 0.73, height * 0.36, width * 0.82, height * 0.46);
  ctx.quadraticCurveTo(width * 0.73, height * 0.51, width * 0.55, height * 0.45);
  ctx.closePath();
  const glassGrad = ctx.createLinearGradient(width * 0.56, height * 0.36, width * 0.82, height * 0.5);
  glassGrad.addColorStop(0, '#0f172a');
  glassGrad.addColorStop(0.55, '#1e293b');
  glassGrad.addColorStop(1, '#38bdf8');
  ctx.fillStyle = glassGrad;
  ctx.fill();

  // Specular highlight reflection on windshield
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(width * 0.61, height * 0.4);
  ctx.quadraticCurveTo(width * 0.71, height * 0.39, width * 0.78, height * 0.45);
  ctx.stroke();

  // Glowing LED headlight near the front nose tip
  const headlightGrad = ctx.createRadialGradient(
    width * 0.84,
    height * 0.6,
    2,
    width * 0.84,
    height * 0.6,
    46,
  );
  headlightGrad.addColorStop(0, '#ffffff');
  headlightGrad.addColorStop(0.35, 'rgba(186, 230, 253, 0.9)');
  headlightGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = headlightGrad;
  ctx.beginPath();
  ctx.arc(width * 0.84, height * 0.6, 46, 0, Math.PI * 2);
  ctx.fill();

  // Side passenger windows receding in perspective scale toward vpX
  for (let wIdx = 0; wIdx < 7; wIdx++) {
    const t0 = 0.16 + wIdx * 0.085;
    const t1 = t0 + 0.055;
    const xA = vpX + 35 + (width * 0.5 - (vpX + 35)) * Math.pow(t0, 1.3);
    const xB = vpX + 35 + (width * 0.5 - (vpX + 35)) * Math.pow(t1, 1.3);
    const yA = vpY + 10 + (height * 0.44 - (vpY + 10)) * Math.pow(t0, 1.25);
    const yB = vpY + 10 + (height * 0.44 - (vpY + 10)) * Math.pow(t1, 1.25);
    const hA = 4 + 28 * Math.pow(t0, 1.3);
    const hB = 4 + 28 * Math.pow(t1, 1.3);

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(xA, yA);
    ctx.lineTo(xB, yB);
    ctx.lineTo(xB, yB + hB);
    ctx.lineTo(xA, yA + hA);
    ctx.closePath();
    ctx.fill();
  }

  // Ultra-close 3D floating signal ring / mechanical boom reaching even closer in foreground
  const sphereX = width * 0.78;
  const sphereY = height * 0.58;
  const sphereR = 112;
  // Subtle crisp rim outline on the nose tip for sharp foreground edge contrast
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(sphereX, sphereY, sphereR, -0.55, 0.85);
  ctx.stroke();

  ctx.restore();

  return new Promise<File>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('演示图转换失败'));
          return;
        }
        resolve(
          new File([blob], 'perspective-express-demo.png', {
            type: 'image/png',
          }),
        );
      },
      'image/png',
    );
  });
}
