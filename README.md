# Fuego en Humen — Campaña de las Guerras del Opio (1839–1860)

[![Jugar ahora en GitHub Pages](https://img.shields.io/badge/Jugar_Online-GitHub_Pages-c9a227?style=for-the-badge)](https://traderxael.github.io/fuego-en-humen/)

**FPS histórico 3D de navegador en Three.js + cannon-es, 100% offline y sin dependencias externas.**

👉 **Jugar ahora:** https://traderxael.github.io/fuego-en-humen/

![Fuego en Humen v4 — Defensa de la muralla junto al Almirante Guan Tianpei](assets/og-cover.png)

---

## Campaña Doble — 5 Batallas Históricas Jugables

Elige libremente cualquier batalla desde el **Selector de Campaña** o abre un enlace directo por URL:

| Batalla | Fecha | Teatro 3D | Enlace directo |
|---|---|---|---|
| **I. Segunda Batalla de Chuenpi** | 7 de enero de 1841 | Bahía exterior de Shajiao y Dajiao · *HEIC Nemesis* (4 fases) | [Jugar Chuenpi](https://traderxael.github.io/fuego-en-humen/?batalla=chuenpi-1841) |
| **II. Fuertes de Humen (el Bogue)** | 23–26 de febrero de 1841 | Batería de Weiyuan, cadena del río y 4 cinemáticas 3D (10 fases) | [Jugar Humen](https://traderxael.github.io/fuego-en-humen/?batalla=humen-1841) |
| **III. Segunda Batalla de Cantón** | 24–30 de mayo de 1841 | Alturas del Norte y Sanyuanli bajo tormenta monzónica (4 fases) | [Jugar Cantón](https://traderxael.github.io/fuego-en-humen/?batalla=canton-1841) |
| **IV. Batalla de Zhenjiang** | 21 de julio de 1842 | Cruce del Yangtsé y Gran Canal bajo sol estival · Gral. Hai Ling (5 fases) | [Jugar Zhenjiang](https://traderxael.github.io/fuego-en-humen/?batalla=zhenjiang-1842) |
| **V. Fuertes de Taku (2.ª Guerra)** | 25 de junio de 1859 | Lodazal del río Hai, estacas y cañoneras hundibles · Victoria Qing (5 fases) | [Jugar Taku 1859](https://traderxael.github.io/fuego-en-humen/?batalla=taku-1859) |

---

## Novedades Principales (v4)

- **IA Táctica Británica (`js/logic/enemy-ai.js`)**: aura de mando de Oficiales (18 m), descargas sincronizadas de pelotón rodilla en tierra, choque moral al caer el oficial, cobertura física detrás de parapetos de sacos de arena en la playa, supresión por fuego cercano, flanqueo coordinado de *Royal Marines* y reposicionamiento de coheteros Congreve.
- **Combate Táctico Ampliado**:
  - **Granada Qing *Huopao* (`Q`)**: cerámica de pólvora negra con rebote, explosión radial, cráter y recarga por bajas o tiempo.
  - **Órdenes a la Guarnición Qing (`F`)**: alterna entre *Fuego libre*, *Concentrar en flanco* y *Defender patio* para los 8 aliados GLB.
  - **Comandante Histórico en el Parapeto**: el **Almirante Guan Tianpei** (`guan-tianpei-rigged.glb`) —y los comandantes equivalentes en las demás batallas— se suma físicamente a la muralla con aura de moral.
  - **Derribo de Escalas (`E`)** y **4 barriles explosivos de pólvora** con reacción en cadena en la playa.
- **Flota Británica Activa y Escenarios 3D**: salvas navales telegrafiadas con anillo de aviso, cráteres persistentes, acantilados costeros, estacas de hierro en Taku y navíos/cañoneras que pueden silenciarse o hundirse con los cañones del fuerte.
- **Audio Espacial 3D y HUD Táctico**: paneo estéreo y atenuación por distancia (`StereoPannerNode`), silbido de balas cercanas, corneta británica, tambores de marcha, **Killfeed**, **Barra de amenaza prioritaria**, **3 dificultades** (*Recluta*, *Veterano*, *Histórico 1841*), **10 Medallas persistentes** y **Códice Histórico** con fuentes primarias.
- **4 Cinemáticas 3D con Narración Neural en Español**: Prólogo de Lin Zexu (1839), Escuadra y *Nemesis* (23 feb 1841), Asalto y Guan Tianpei (26 feb 1841) y Campana de Humen.

---

## Controles

| Tecla | Acción |
|---|---|
| `W` `A` `S` `D` | Moverse |
| Ratón | Mirar (clic en la escena para capturar el puntero) |
| Clic izquierdo | Disparar (mosquete / trabuco) o combo de tajo (sable) |
| Clic derecho | Apuntar con miras (mosquete / trabuco) o guardia / desvío *parry* (sable) |
| `1` / `2` / `3` o rueda | Mosquete / Sable *Liuyedao* / Trabuco Qing |
| `Q` | Lanzar granada incendiaria *Huopao* |
| `F` | Cambiar orden táctica de la guarnición aliada |
| `E` | Derribar escala de asalto / Disparar cañón o jingal / Puesto médico |
| `R` | Recargar (pulsa en la zona dorada para **Recarga activa**) |
| `C` / `Ctrl` | Agacharse tras el parapeto |
| `H` | Usar botiquín portátil (+45 HP) o puesto médico |
| `G` | Solicitar apoyo de señales (munición / reparación / salva de reserva) |
| `Shift` / `Espacio` | Correr / Saltar |
| `M` / `V` / `Esc` | Música / Voz del narrador / Pausa y Ajustes |

---

## Ejecución local y Tests

```bash
# Servir localmente (recomendado para cargar modelos GLB y voces MP3)
python -m http.server 8820
# Abrir http://localhost:8820

# Ejecutar la suite completa de tests (129 tests en Node, sin dependencias)
npm test
```

Con `?debug=1` al final de la URL se exponen `window.__game`, `__state`, `__player`, `__physics` y `__enemies` para depuración.

---

## Fuentes Históricas y Créditos

Todos los hechos presentados en informes, tarjetas, cinemáticas y el Códice están contrastados con fuentes primarias y de referencia (*London Gazette* n.º 19987 del 11 jun 1841, *MIT Visualizing Cultures*, despachos de Sir Hugh Gough y Sir James Hope, *Royal Navy Admiralty Records* y registros Qing).

Proyecto original en Three.js + cannon-es (MIT), funcionando 100% offline.
