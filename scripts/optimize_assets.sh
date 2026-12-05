#!/usr/bin/env bash
# Optimiza los GLB de Fuego en Humen para WebGL.
#
# Se ejecuta en la CPU Linux alquilada (EcoHash), sobre una copia del repo.
# Uso:
#   bash scripts/optimize_assets.sh [IN_DIR] [OUT_DIR]
#
# Resultado:
#   OUT_DIR/*.glb  +  OUT_DIR/report.tsv  (bytes antes / después / reducción)
#
# Después se corre `npm test` con los assets optimizados en su sitio para
# confirmar que los 129 tests siguen pasando antes de integrar.

set -euo pipefail

IN_DIR="${1:-assets/models}"
OUT_DIR="${2:-assets/models/opt}"
WORK="$(mktemp -d)"

echo "[1/5] Instalando gltf-transform y herramientas de compresión..."
npm install --silent --no-fund --no-audit \
  @gltf-transform/cli@4 @gltf-transform/extensions@4 \
  sharp@0.33 meshoptimizer@0.22

GLTF="npx --no-install gltf-transform"
REPORT="$OUT_DIR/report.tsv"
mkdir -p "$OUT_DIR"
printf "archivo\tbytes_antes\tbytes_despues\treduccion_pct\ttris_antes\ttris_despues\n" > "$REPORT"

shopt -s nullglob
for src in "$IN_DIR"/*.glb "$IN_DIR"/**/*.glb; do
  [ -f "$src" ] || continue
  name="$(basename "$src")"
  dst="$OUT_DIR/$name"
  before_bytes="$(stat -c%s "$src")"
  before_tris="$($GLTF inspect "$src" 2>/dev/null | awk -F': ' '/triangles/ {print $2; exit}')"
  before_tris="${before_tris:-0}"

  echo "[2/5] $name ($before_bytes bytes, $before_tris tris)"

  # 1) Limpieza y deduplicación de buffers.
  $GLTF copy "$src" "$WORK/a.glb" > /dev/null
  # 2) Simplificación con tolerancia geométrica (conserva UV y pesos de rig).
  $GLTF simplify "$WORK/a.glb" "$WORK/b.glb" --ratio 0.6 --error 0.001 > /dev/null
  # 3) Texturas a WebP y atlas máximo 1024 px.
  $GLTF resize "$WORK/b.glb" "$WORK/c.glb" --width 1024 --height 1024 > /dev/null
  $GLTF webp "$WORK/c.glb" "$dst" > /dev/null

  after_bytes="$(stat -c%s "$dst")"
  after_tris="$($GLTF inspect "$dst" 2>/dev/null | awk -F': ' '/triangles/ {print $2; exit}')"
  after_tris="${after_tris:-0}"
  reduction="$(awk -v a="$before_bytes" -v b="$after_bytes" 'BEGIN { printf "%.2f", 100 * (1 - b / a) }')"
  printf "%s\t%s\t%s\t%s\t%s\t%s\n" \
    "$name" "$before_bytes" "$after_bytes" "$reduction" "$before_tris" "$after_tris" >> "$REPORT"
  echo "        -> $after_bytes bytes, $after_tris tris ($reduction % menos)"
done

echo "[3/5] Resumen:"
column -t -s $'\t' "$REPORT"

echo "[4/5] Verificando integridad de los GLB optimizados..."
for dst in "$OUT_DIR"/*.glb; do
  $GLTF validate "$dst" > /dev/null
  echo "        OK $(basename "$dst")"
done

echo "[5/5] Listo. Integrar con:"
echo "        cp $OUT_DIR/*.glb assets/models/ && npm test"
rm -rf "$WORK"