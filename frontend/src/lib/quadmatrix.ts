/**
 * Computes a CSS matrix3d() that maps a rectangle's own corners onto four
 * arbitrary destination points (a planar homography), so a flat, normally-
 * designed element can be pinned onto a photographed quadrilateral (e.g. a
 * laptop screen shot at a slight angle) instead of just being scaled into
 * its bounding box.
 *
 * Both src and dst points must be in the same coordinate space: pixels
 * relative to the transformed element's own top-left corner (CSS 3D
 * transforms apply in the element's local box before it's positioned).
 */

export type Point = { x: number; y: number };

function solve8x8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];

    const pivotVal = M[col][col];
    if (Math.abs(pivotVal) < 1e-12) continue;
    for (let j = col; j <= n; j++) M[col][j] /= pivotVal;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }

  return M.map(row => row[n]);
}

export function computeMatrix3d(src: [Point, Point, Point, Point], dst: [Point, Point, Point, Point]): string {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: X, y: Y } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
    b.push(X);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
    b.push(Y);
  }

  const [a, bb, c, d, e, f, g, h] = solve8x8(A, b);

  // Embed the 3x3 homography [[a,bb,c],[d,e,f],[g,h,1]] into a CSS matrix3d.
  // CSS matrix3d is column-major and multiplies (x, y, 0, 1); the w-component
  // it produces (g*x + h*y + 1) is what the browser uses for the perspective
  // divide, which is exactly the denominator the homography needs.
  return `matrix3d(${a},${d},0,${g}, ${bb},${e},0,${h}, 0,0,1,0, ${c},${f},0,1)`;
}
