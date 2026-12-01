// Campaign data: full Opium Wars Dual Campaign (1839–1860) for "Fuego en Humen".
//
// Everything the game states as history lives here, with its source, so the
// fiction (the player) and the record (the facts) never get mixed up.
// The player is a fictional defender; every date, number and name around him
// is taken from primary and secondary historical accounts.
//
// Browser global `CAMPAIGN`; also guarded for Node tooling consistency.

var CAMPAIGN = (function () {
  var BASE_WAVES = (typeof WAVES !== 'undefined')
    ? WAVES
    : (typeof module !== 'undefined' && module.exports ? require('../logic/config').WAVES : []);

  function makeWave(count, interval, hp, damage, archetypes, phase, date, objective, artillery) {
    var list = archetypes.slice(0, count);
    while (list.length < count) list.push(list.length % 3 === 0 ? 'marine' : 'rifleman');
    return {
      count: count,
      interval: interval,
      hp: hp,
      damage: damage,
      archetypes: list,
      phase: phase,
      date: date,
      objective: objective,
      artillery: artillery || 0,
    };
  }

  var SIGNALS_DEFAULT = [
    { id: 'municion', cost: 300, label: 'Munición de reserva', text: 'Cajas de cartuchos de papel desde el almacén del fuerte.' },
    { id: 'reparar', cost: 500, label: 'Reparar la muralla', text: 'Los zapadores rellenan el parapeto con adobe y cestos de tierra.' },
    { id: 'fuego', cost: 750, label: 'Fuego de cañón de reserva', text: 'Una pieza de la batería sur, cargada y con mecha.' },
  ];

  // ── 1. SEGUNDA BATALLA DE CHUENPI (7 enero 1841) ─────────────────────────
  var MISSION_CHUENPI = {
    id: 'chuenpi-1841',
    index: 1,
    war: 'Primera Guerra del Opio (1839–1842)',
    title: 'Segunda Batalla de Chuenpi',
    shortTitle: 'Chuenpi · 1841',
    kicker: 'Batalla I · Primera Guerra del Opio',
    date: '7 de enero de 1841',
    place: 'Fuertes de Shajiao (Chuenpi) y Dajiao · entrada exterior del Bogue',
    unit: 'Guarnición de Shajiao · al mando del coronel Chen Liansheng (陈连升)',
    playerRole: 'Fusilero de la avanzada costera',
    theme: 'chuenpi',
    commanderWave: 4,
    commanderName: 'Coronel Chen Liansheng',
    hasCinematic: false,
    brief: [
      'Antes de forzar los fuertes interiores de Humen, la escuadra de Charles Elliot y el mayor Thomas Simson Pratt golpea los centinelas exteriores del río de la Perla: Shajiao (Chuenpi) y Dajiao.',
      'El vapor de casco de hierro HEIC Nemesis estrena sus cohetes Congreve contra los juncos de guerra en la cala de Anson mientras 1.461 soldados británicos e indios rodean la colina de Shajiao.',
      'El coronel Chen Liansheng y su hijo se niegan a abandonar la batería superior. Sostén las murallas exteriores el mayor tiempo posible.',
    ],
    waves: [
      makeWave(6, 1.5, 42, 9, ['rifleman', 'rifleman', 'marine', 'rifleman', 'rifleman', 'marine'], 'Desembarco en la cala', '7 de enero de 1841 · 09:00', 'Repele la vanguardia de los Royal Marines', 0),
      makeWave(10, 1.05, 52, 12, ['rifleman', 'marine', 'rifleman', 'rocketeer', 'officer', 'rifleman', 'marine', 'rifleman', 'rifleman', 'marine'], 'Cohetes del Nemesis', '7 de enero de 1841 · 10:15', 'Contrarresta los cohetes Congreve y la artillería', 1),
      makeWave(14, 0.85, 64, 15, ['marine', 'rifleman', 'rocketeer', 'marine', 'officer', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'rocketeer', 'marine', 'rifleman', 'marine'], 'Asalto a la batería alta', '7 de enero de 1841 · 11:10', 'Frena el flanqueo sobre el parapeto de Shajiao', 2),
      makeWave(18, 0.68, 78, 18, ['marine', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'marine'], 'La resistencia de Chen Liansheng', '7 de enero de 1841 · 12:00', 'Defiende la bandera junto al coronel Chen Liansheng', 2),
    ],
    facts: [
      {
        tag: '7 ene 1841',
        text: 'El 7 de enero de 1841, 1.461 soldados británicos y de la Compañía de las Indias Orientales bajo el mayor T. S. Pratt desembarcaron junto al fuerte de Shajiao (Chuenpi), mientras los navíos HMS Calliope, Hyacinth y Larne bombardeaban Dajiao.',
        source: 'London Gazette (1841) · Second Battle of Chuenpi',
      },
      {
        tag: 'Bautismo del Nemesis',
        text: 'El vapor de hierro HEIC Nemesis entró en combate por primera vez y disparó cohetes Congreve en la bahía de Anson, destruyendo o capturando 11 juncos de guerra Qing en aguas someras donde las fragatas de vela no podían entrar.',
        source: 'W. D. Bernard & W. H. Hall · Narrative of the Voyages of the Nemesis (1844)',
      },
      {
        tag: 'Chen Liansheng',
        text: 'El coronel Chen Liansheng (陈连升) y su hijo Chen Jupeng cayeron combatiendo en Shajiao; las bajas chinas superaron los 277 muertos y 462 heridos frente a 38 heridos británicos.',
        source: 'Archivo Qing · Second Battle of Chuenpi (7 ene 1841)',
      },
    ],
    radio: [
      { id: 'start', speaker: 'Coronel Chen Liansheng', text: '¡Ese vapor de hierro entra por aguas bajas! Mantened los puestos de Shajiao.' },
      { id: 'wave2', speaker: 'Vigía de Dajiao', text: '¡Cohetes Congreve desde la cala! ¡Cuidado con los juncos y la batería de playa!' },
      { id: 'officer', speaker: 'Coronel Chen Liansheng', text: '¡Su oficial ha caído! Aprovechad la confusión para limpiar la playa.' },
      { id: 'wave3', speaker: 'Coronel Chen Liansheng', text: 'El 37.º de Madrás y los Marines suben por la cresta. ¡Que no pisen el parapeto!' },
      { id: 'lowFort', speaker: 'Vigía de Shajiao', text: '¡La batería de tierra se resquebraja! ¡A los cañones antes de que nos envuelvan!' },
    ],
    beats: [
      { id: 'chuenpi-start', trigger: { type: 'wave', value: 1 }, title: '7 de enero de 1841 · Shajiao', text: 'El HEIC Nemesis y las columnas de desembarco del mayor Pratt abren la campaña de 1841 sobre las defensas exteriores del Bogue.', source: 'London Gazette · Second Battle of Chuenpi' },
      { id: 'chuenpi-nemesis', trigger: { type: 'wave', value: 2 }, title: 'Cohetes en la bahía de Anson', text: 'Los cohetes incendiarios lanzados por el vapor de hierro Nemesis desatan el caos entre los juncos de madera de la escuadra de Guangdong.', source: 'Narrative of the Voyages of the Nemesis (1844)' },
    ],
    objectives: {
      1: 'Repele la vanguardia de los Royal Marines',
      2: 'Contrarresta los cohetes Congreve y la artillería',
      3: 'Frena el flanqueo sobre el parapeto de Shajiao',
      4: 'Defiende la bandera junto al coronel Chen Liansheng',
    },
    signals: SIGNALS_DEFAULT,
  };

  // ── 2. BATALLA DEL BOGUE / FUERTES DE HUMEN (23–26 febrero 1841) ─────────
  var MISSION_HUMEN = {
    id: 'humen-1841',
    index: 2,
    war: 'Primera Guerra del Opio (1839–1842)',
    title: 'Los fuertes de Humen',
    shortTitle: 'Humen · 1841',
    kicker: 'Batalla II · Primera Guerra del Opio',
    date: '23 – 26 de febrero de 1841',
    place: 'Boca de Humen (el Bogue) · delta del río de la Perla, Guangdong',
    unit: 'Batería de Weiyuan · guarnición de Guangdong, al mando de 关天培',
    playerRole: 'Tirador de la muralla · literado',
    theme: 'humen',
    commanderWave: 5,
    commanderName: 'Almirante Guan Tianpei',
    hasCinematic: true,
    waves: BASE_WAVES,
    brief: [
      'Lin Zexu ha hecho destruir el opio. Londres ha enviado cañones. Esta vez no es un bergantín: es la escuadra entera, con sus vapores de hierro y su desembarco.',
      'Los fuertes de Humen (la Boca del Tigre) guardan la garganta del río de la Perla: sin ellos, la flota puede subir hasta Cantón. Más de quinientas piezas y miles de defensores frente a doce navíos y vapores de hierro.',
      'Tú estás en la batería de Weiyuan, con el mar a la espalda y el río delante. No ganas la guerra: ganas las horas que la historia tardó en cerrarse.',
    ],
    facts: [
      {
        tag: '3–25 jun 1839',
        text: 'Del 3 al 25 de junio de 1839 (23 días), en la playa de Zhenkou (Humen), el comisario imperial Lin Zexu y 500 obreros destruyeron el opio entregado por Charles Elliot. En lugar de quemarlo, lo disolvieron en fosas de piedra y madera (~45 × 23 m) con agua de mar, sal y cal viva, vaciándolas con la marea baja: 19.187 cajas y 2.119 sacos, equivalentes a 2.376.254 jin (~1.150 – 1.400 toneladas métricas).',
        source: 'MIT Visualizing Cultures · Archivo Qing (Lin Zexu) · Destruction of opium at Humen',
      },
      {
        tag: 'Humen (el Bogue)',
        text: 'El sistema defensivo de la Boca del Tigre abarcaba los fuertes de Shajiao, Dajiao, Hengdang (Wangtong), Yong’an, Gonggu, Zhenyuan, Jingyuan y Weiyuan, con más de 506 piezas de artillería en el complejo (339 capturadas el 26 de febrero), 30 juncos de guerra y guarniciones que sumaban unos 2.000 hombres en Wangtong y cientos en Anunghoy.',
        source: 'London Gazette n.º 19987 (11 jun 1841) · Battle of the Bogue',
      },
      {
        tag: '23 feb 1841',
        text: 'El 23 de febrero, el capitán Thomas Herbert y el plenipotenciario Charles Elliot remontaron en el vapor de hierro HEIC Nemesis (teniente W. H. Hall) el paso posterior de Anunghoy con las pinazas del Calliope, Samarang, Herald y Alligator. Asaltaron una batería enmascarada de 20 cañones montados e inutilizaron otros 60 desmontados (~80 en total): cero bajas británicas y 20–30 bajas chinas.',
        source: 'London Gazette n.º 19987 (11 jun 1841) · parte del cap. Thomas Herbert',
      },
      {
        tag: '26 feb · 11:00–13:20',
        text: 'Tras quedar detenidos por la calma desde las 07:00, el viento sopló a las 11:00 y los navíos HMS Blenheim (74 cañones) y HMS Melville (72) bombardearon Anunghoy. A las 13:20, el capitán Sir Humphrey Fleming Senhouse desembarcó en la batería sur con unos 300 Royal Marines y marineros; a las 13:30 las fortificaciones estaban tomadas.',
        source: 'London Gazette n.º 19987 (11 jun 1841) · parte de Sir H. F. Senhouse',
      },
      {
        tag: '26 feb · 13:30',
        text: 'Bajo el mayor Thomas Simson Pratt (26.º Cameronians) desembarcaron 1.037 tropas en Wangtong Norte desde los vapores Nemesis y Madagascar: destacamentos de los regimientos 26.º y 49.º, el 37.º de Infantería Nativa de Madrás, los Voluntarios de Bengala y los Royal Marines. El mayor Johnstone guió las escalas, el capitán Ellis forzó la puerta, el capitán Duff mandó el 37.º y el capitán Ince los Voluntarios de Bengala.',
        source: 'London Gazette n.º 19987 (11 jun 1841) · despacho del mayor T. S. Pratt',
      },
      {
        tag: 'Balance del día',
        text: 'El 26 de febrero se capturaron 339 piezas de artillería —167 de ellas en Wangtong— y se rindieron unos 1.300 defensores. Las bajas británicas fueron únicamente 5 heridos (sin muertos en el asalto principal), frente a más de 500 bajas chinas entre muertos y heridos. La cadena de hierro del Bogue fue abierta por los vapores.',
        source: 'London Gazette n.º 19987 (11 jun 1841) · Battle of the Bogue',
      },
      {
        tag: 'Almirante Guan Tianpei',
        text: '关天培 (1781 – 26 de febrero de 1841), comandante en jefe naval de Guangdong, resistió con unos 400 hombres, confió su sello imperial de almirante (提督大印) para el emperador Daoguang y murió combatiendo en la puerta de la batería con más de una decena de heridas (bayoneta en el pecho según el parte británico). El 27 de febrero su familia reclamó el cuerpo y el navío HMS Blenheim (74 cañones) lo despidió con una salva de minuto; la campana de Humen capturada por Senhouse fue donada por su viuda en 1844 a St Mary’s Church, Gosforth.',
        source: 'Archivo Qing · London Gazette (1841) · Guan Tianpei',
      },
      {
        tag: 'Cantón y Tratado de Nankín',
        text: 'Con el Bogue abierto, el mayor general Sir Hugh Gough (llegado a China el 2 de marzo de 1841) tomó las alturas de Cantón; el 27 de mayo de 1841 Charles Elliot pactó un rescate de 6 millones de dólares de plata. El 29 de agosto de 1842, a bordo del HMS Cornwallis, se firmó el Tratado de Nankín: cesión a perpetuidad de Hong Kong, 21 millones de dólares en indemnizaciones y apertura de cinco puertos (Cantón, Shanghái, Ningbo, Fuzhou y Xiamen).',
        source: 'Treaty of Nanking (29 ago 1842) · Ransom of Canton (27 may 1841)',
      },
    ],
    radio: [
      { id: 'start', speaker: 'Sargento Chen', text: '¡A la muralla! Los ingleses han tomado la playa. Que nadie abandone su tronera.' },
      { id: 'wave2', speaker: 'Sargento Chen', text: 'Traen cañones de campaña. Si no los callamos, nos bombardearán el fuerte desde el mar.' },
      { id: 'officer', speaker: 'Sargento Chen', text: '¡Han caído su oficial! Sin cabeza, la columna se rompe sola. ¡Seguid!' },
      { id: 'wave3', speaker: 'Comandante Guan Tianpei', text: 'La cadena del río ya no nos protege. Escribid a la autoridad provincial: si Humen cae, cae la puerta de Canton.' },
      { id: 'lowFort', speaker: 'Sargento Chen', text: '¡La muralla se abre! Replegad las piezas de la batería norte. ¡Que no se fisgone el fuerte!' },
    ],
    beats: [
      { id: 'landing', trigger: { type: 'wave', value: 1 }, title: '23 de febrero de 1841', text: 'La escuadra forzando la bocana. El Nemesis y las pinazas buscan el paso posterior de la isla de Anunghoy: si encuentran la espalda de las baterías, la línea entera se vuelve por tierra.', source: 'London Gazette n.º 19987 · Battle of the Bogue' },
      { id: 'artillery', trigger: { type: 'kill', value: 'artillery' }, title: 'Silencio a la artillería', text: 'Los cañones de la artillería británica castigaban el fuerte desde la playa. Sin cañones enemigos, la muralla aguanta; con ellos, el fuerte cae por dentro.', source: 'Engagement Archive · Battle of Humen' },
      { id: 'officer', trigger: { type: 'kill', value: 'officer' }, title: 'El oficial de la columna', text: 'En el parte del mayor Thomas Simson Pratt (London Gazette n.º 19987): 1.037 hombres desembarcados por la espalda, con el mayor Johnstone escalando, el capitán Ellis forzando la puerta, el capitán Duff con el 37.º y el capitán Ince con los Voluntarios de Bengala. Sin guía, el ascenso se convierte en una carrera.', source: 'London Gazette n.º 19987 (11 jun 1841) · despacho del mayor T. S. Pratt' },
      { id: 'assault', trigger: { type: 'wave', value: 3 }, title: '26 de febrero de 1841 · 13:20', text: 'Tras el bombardeo, Senhouse desembarca en la batería sur con unos 300 Royal Marines y marineros. La cuerda de la escala choca contra la piedra: por primera vez los ingleses están en la muralla.', source: 'London Gazette n.º 19987 · Battle of the Bogue' },
      { id: 'guan', trigger: { type: 'guan', value: 1 }, title: 'El almirante en su puesto', text: '关天培 no suelta el cañón. Un soldado le pide que se retire; se niega —rendirse sería traición— y entrega su sello para que llegue al emperador. Un proyectil lo alcanza allí mismo, con cuatrocientos hombres a su lado. Su cuerpo lo reclamará su familia al día siguiente.', source: 'Archivo Qing · Guan Tianpei' },
    ],
    objectives: {
      1: 'Repele el desembarco de la playa',
      2: 'Silencia la artillería enemiga',
      3: 'Resiste hasta el último asalto',
    },
    signals: SIGNALS_DEFAULT,
  };

  // ── 3. SEGUNDA BATALLA DE CANTÓN (24–30 mayo 1841) ───────────────────────
  var MISSION_CANTON = {
    id: 'canton-1841',
    index: 3,
    war: 'Primera Guerra del Opio (1839–1842)',
    title: 'Segunda Batalla de Cantón',
    shortTitle: 'Cantón · 1841',
    kicker: 'Batalla III · Primera Guerra del Opio',
    date: '24 – 30 de mayo de 1841',
    place: 'Alturas del Norte de Cantón y aldea de Sanyuanli · Guangdong',
    unit: 'Guarnición de las Cuatro Fortalezas del Norte y milicias de Guangdong',
    playerRole: 'Defensor de las colinas de Cantón',
    theme: 'canton',
    commanderWave: 4,
    commanderName: 'Comandante de la Guardia de Cantón',
    hasCinematic: false,
    brief: [
      'Tras el fracasado ataque incendiario nocturno de Yishan el 21 de mayo, el mayor general Sir Hugh Gough y el capitán Sir Humphrey Senhouse desembarcan 6.000 hombres por el oeste de Cantón con el apoyo del Nemesis y el Atlanta.',
      'Bajo nubes de tormenta monzónica, las columnas británicas escalan las Alturas del Norte para dominar las murallas de la ciudad. El 27 de mayo las autoridades pactarán un rescate de seis millones de dólares, pero el 29 y 30 de mayo las milicias campesinas de Sanyuanli rodearán a los invasores bajo la lluvia torrencial.',
      'Sostén el reducto de las Alturas del Norte mientras el aguacero empapa la pólvora británica.',
    ],
    waves: [
      makeWave(10, 1.15, 55, 13, ['rifleman', 'marine', 'rifleman', 'rifleman', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'rifleman'], 'Avance sobre las colinas', '24 de mayo de 1841 · 18:00', 'Frena el despliegue británico desde Tsing-poo', 1),
      makeWave(14, 0.9, 68, 16, ['marine', 'rifleman', 'rocketeer', 'marine', 'officer', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'rocketeer', 'marine', 'rifleman', 'marine'], 'Asalto a los cuatro fuertes', '25 de mayo de 1841 · 09:30', 'Protege el parapeto frente a las columnas de Gough', 2),
      makeWave(18, 0.72, 82, 19, ['marine', 'rifleman', 'marine', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'marine'], 'Tormenta sobre las murallas', '26 de mayo de 1841 · 15:00', 'Resiste el fuego de mortero bajo el aguacero', 2),
      makeWave(22, 0.58, 98, 22, ['marine', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'officer', 'rifleman', 'marine', 'rifleman', 'marine', 'marine'], 'Levantamiento de Sanyuanli', '29–30 de mayo de 1841', 'Contraataca junto a la guardia bajo la lluvia', 3),
    ],
    facts: [
      {
        tag: '24–25 may 1841',
        text: 'El mayor general Sir Hugh Gough y Sir Humphrey Fleming Senhouse desembarcaron unos 6.000 efectivos británicos e indios (con apoyo del Nemesis, el Atlanta y 7 buques de guerra) y tomaron en dos días los cuatro fuertes que dominaban el norte de Cantón.',
        source: 'London Gazette (1841) · Battle of Canton (May 1841)',
      },
      {
        tag: 'Rescate y bajas',
        text: 'El 27 de mayo se firmó el rescate de Cantón por 6 millones de dólares de plata. Las bajas británicas fueron 15 muertos y 112–127 heridos; las bajas chinas se estimaron en alrededor de 1.000 muertos y entre 1.750 y 3.000 heridos.',
        source: 'Battle of Canton (May 1841) · Despacho de Sir Hugh Gough',
      },
      {
        tag: 'Sanyuanli (29–30 may)',
        text: 'El 29 y 30 de mayo, miles de aldeanos armados de Sanyuanli hostigaron y cercaron a tropas británicas en las colinas inundadas bajo un diluvio que inutilizó numerosos mosquetes de chispa antes de la retirada ordenada por Gough.',
        source: 'Incidente de Sanyuanli (mayo 1841) · Archivo de Guangdong',
      },
    ],
    radio: [
      { id: 'start', speaker: 'Capitán de Cantón', text: '¡Columnas de casacas rojas en las alturas! Mantened el fuego cerrado sobre la ladera.' },
      { id: 'wave2', speaker: 'Capitán de Cantón', text: 'Gough sube cañones de campaña hacia el fuerte norte. ¡Destruid sus piezas antes de que abran brecha!' },
      { id: 'officer', speaker: 'Miliciano de Sanyuanli', text: '¡Cayó su oficial! Sus filas vacilan en el barro.' },
      { id: 'wave3', speaker: 'Capitán de Cantón', text: 'La lluvia apaga sus llaves de chispa. ¡A la muralla con sables y trabucos!' },
      { id: 'lowFort', speaker: 'Capitán de Cantón', text: '¡El reducto norte cede! ¡Concentrad la defensa en el patio!' },
    ],
    beats: [
      { id: 'canton-gough', trigger: { type: 'wave', value: 1 }, title: '24 de mayo de 1841 · Alturas de Cantón', text: 'Sir Hugh Gough despliega 6.000 tropas para dominar las murallas de Cantón desde el norte, cortando las líneas de Yishan y Yang Fang.', source: 'Despacho de Sir Hugh Gough (1841)' },
      { id: 'canton-sanyuanli', trigger: { type: 'wave', value: 4 }, title: '29–30 de mayo · Sanyuanli', text: 'Una tormenta monzónica transforma los arrozales en lodazales; las milicias locales de Sanyuanli acosan a los fusileros británicos hasta obligar al mando a replegar sus piquetes.', source: 'Archivo de Guangdong · Sanyuanli (1841)' },
    ],
    objectives: {
      1: 'Frena el despliegue británico desde Tsing-poo',
      2: 'Protege el parapeto frente a las columnas de Gough',
      3: 'Resiste el fuego de mortero bajo el aguacero',
      4: 'Contraataca junto a la guardia bajo la lluvia',
    },
    signals: SIGNALS_DEFAULT,
  };

  // ── 4. BATALLA DE ZHENJIANG (21 julio 1842) ──────────────────────────────
  var MISSION_ZHENJIANG = {
    id: 'zhenjiang-1842',
    index: 4,
    war: 'Primera Guerra del Opio (1839–1842)',
    title: 'Batalla de Zhenjiang',
    shortTitle: 'Zhenjiang · 1842',
    kicker: 'Batalla IV · Primera Guerra del Opio',
    date: '21 de julio de 1842',
    place: 'Cruce del río Yangtsé y el Gran Canal · provincia de Jiangsu',
    unit: 'Estandartes Manchúes y Ejército del Estandarte Verde · General Hai Ling (海龄)',
    playerRole: 'Defensor de la puerta oeste de Zhenjiang',
    theme: 'zhenjiang',
    commanderWave: 4,
    commanderName: 'General Hai Ling',
    hasCinematic: false,
    brief: [
      'Julio de 1842. La expedición británica remonta el río Yangtsé hasta Zhenjiang (Chinkiang), la llave del Gran Canal que abastece de grano a Pekín.',
      'Sir Hugh Gough lanza casi 7.000 hombres con el apoyo naval de Sir William Parker bajo un calor sofocante de verano. El general tártaro manchú Hai Ling cierra las puertas de la ciudad y ordena luchar casa por casa y muralla por muralla.',
      'Fue el combate más feroz cuerpo a cuerpo de toda la Primera Guerra del Opio; tras su caída, el camino a Nankín quedó abierto.',
    ],
    waves: [
      makeWave(12, 1.05, 65, 15, ['rifleman', 'marine', 'rifleman', 'marine', 'officer', 'rifleman', 'marine', 'rifleman', 'rocketeer', 'marine', 'rifleman', 'marine'], 'Desembarco en el Yangtsé', '21 de julio de 1842 · 07:00', 'Repele las brigadas británicas en la orilla del Yangtsé', 1),
      makeWave(16, 0.85, 80, 18, ['marine', 'rifleman', 'rocketeer', 'marine', 'officer', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman'], 'Escalas en la puerta norte', '21 de julio de 1842 · 09:30', 'Derriba las escalas y silencia las baterías de campaña', 2),
      makeWave(20, 0.7, 95, 21, ['marine', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'marine', 'marine'], 'Voladura de la puerta oeste', '21 de julio de 1842 · 11:30', 'Contén la brecha de la puerta oeste bajo el sol abrasador', 2),
      makeWave(24, 0.56, 112, 25, ['marine', 'rifleman', 'marine', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'officer', 'rifleman', 'marine', 'rocketeer', 'marine', 'rifleman', 'marine', 'marine'], 'Los Estandartes de Hai Ling', '21 de julio de 1842 · 13:00', 'Combate en la muralla junto al general Hai Ling', 3),
      makeWave(28, 0.45, 130, 28, ['marine', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'officer', 'rifleman', 'marine', 'rocketeer', 'marine', 'rifleman', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine'], 'Último bastión del Gran Canal', '21 de julio de 1842 · 15:00', 'Sostén el bastión de Zhenjiang hasta el último disparo', 4),
    ],
    facts: [
      {
        tag: '21 jul 1842',
        text: 'En el cruce del Yangtsé y el Gran Canal, ~6.900 soldados británicos bajo Sir Hugh Gough y la flota de Sir William Parker asaltaron Zhenjiang, cortando el transporte imperial de grano hacia el norte de China.',
        source: 'Battle of Chinkiang (21 jul 1842) · Despachos de Gough y Parker',
      },
      {
        tag: 'Resistencia más feroz',
        text: 'Los estandartes manchúes y mongoles dirigidos por el general Hai Ling (海龄) lucharon cuerpo a cuerpo con enorme tenacidad bajo un calor extremo. Los británicos sufrieron 37 muertos, 128 heridos y 3 desaparecidos —su batalla más sangrienta de la guerra— frente a unas 1.000 bajas militares Qing.',
        source: 'Battle of Chinkiang (1842) · Registro de bajas británico y Archivo Qing',
      },
      {
        tag: 'Camino a Nankín',
        text: 'Hai Ling pereció en el incendio de su residencia al negarse a rendirse. Al quedar bloqueado el Gran Canal y amenazada Nankín, la corte imperial aceptó negociar el Tratado de Nankín (29 de agosto de 1842 a bordo del HMS Cornwallis).',
        source: 'Treaty of Nanking (29 ago 1842) · Archivo Qing',
      },
    ],
    radio: [
      { id: 'start', speaker: 'General Hai Ling', text: '¡Cerrad las puertas de Zhenjiang! Quien cruce el Gran Canal lo hará sobre nuestras espadas.' },
      { id: 'wave2', speaker: 'General Hai Ling', text: 'Sus zapadores acercan pólvora a la puerta oeste. ¡Fuego a discreción desde las almenas!' },
      { id: 'officer', speaker: 'Oficial de los Estandartes', text: '¡Su oficial ha caído bajo el sol del Yangtsé! ¡Empujadlos hacia las barcazas!' },
      { id: 'wave3', speaker: 'General Hai Ling', text: 'Ni un paso atrás. Los Estandartes resisten en la muralla.' },
      { id: 'lowFort', speaker: 'Oficial de los Estandartes', text: '¡La puerta arde! ¡Formad cuadro en el patio y preparad los sables!' },
    ],
    beats: [
      { id: 'zhenjiang-canal', trigger: { type: 'wave', value: 1 }, title: '21 de julio de 1842 · El Gran Canal', text: 'Zhenjiang guarda la unión del río Yangtsé y el Gran Canal. Su pérdida corta el flujo de grano hacia Pekín y decide el desenlace de la Primera Guerra del Opio.', source: 'Battle of Chinkiang (1842)' },
      { id: 'zhenjiang-hailing', trigger: { type: 'wave', value: 4 }, title: 'General Hai Ling en las murallas', text: 'El general tártaro Hai Ling dirige personalmente a los estandartes manchúes en combates cuerpo a cuerpo bajo el calor extremo de julio.', source: 'Archivo Qing · Battle of Chinkiang' },
    ],
    objectives: {
      1: 'Repele las brigadas británicas en la orilla del Yangtsé',
      2: 'Derriba las escalas y silencia las baterías de campaña',
      3: 'Contén la brecha de la puerta oeste bajo el sol abrasador',
      4: 'Combate en la muralla junto al general Hai Ling',
      5: 'Sostén el bastión de Zhenjiang hasta el último disparo',
    },
    signals: SIGNALS_DEFAULT,
  };

  // ── 5. SEGUNDA BATALLA DE LOS FUERTES DE TAKU (25 junio 1859 — 2ª Guerra) ─
  var MISSION_TAKU = {
    id: 'taku-1859',
    index: 5,
    war: 'Segunda Guerra del Opio (1856–1860)',
    title: 'Fuertes de Taku (1859)',
    shortTitle: 'Taku · 1859',
    kicker: 'Batalla V · Segunda Guerra del Opio · Victoria Qing',
    date: '25 de junio de 1859',
    place: 'Desembocadura del río Hai (Peiho) · Tianjin',
    unit: 'Baterías de Taku · al mando del príncipe mongol Sengge Rinchen (僧格林沁)',
    playerRole: 'Artillero y defensor de la batería sur de Taku',
    theme: 'taku',
    commanderWave: 4,
    commanderName: 'General Sengge Rinchen',
    hasCinematic: false,
    navalObjective: true,
    brief: [
      'Junio de 1859, Segunda Guerra del Opio. Tras las humillaciones previas, el general mongol Sengge Rinchen ha reconstruido los Fuertes de Taku en el río Hai con cañones pesados ocultos, barreras de troncos encadenados y fosos de barro sembrados de estacas de hierro.',
      'El contralmirante británico Sir James Hope intenta forzar el paso a sangre y fuego con once cañoneras de poco calado (HMS Plover, Lee, Kestrel, Cormorant, Opossum...) y una columna anglo-francesa de desembarco.',
      'Cuando las cañoneras quedan atrapadas en la barrera del río, las troneras de Taku se abren a quemarropa. Esta es una victoria histórica real Qing: hunde las cañoneras y rechaza el asalto sobre el lodazal.',
    ],
    waves: [
      makeWave(12, 1.0, 70, 16, ['rifleman', 'marine', 'rifleman', 'marine', 'officer', 'rifleman', 'marine', 'rifleman', 'rocketeer', 'marine', 'rifleman', 'marine'], 'Las barreras del río Hai', '25 de junio de 1859 · 14:30', 'Abre fuego al entrar las cañoneras en la trampa', 2),
      makeWave(16, 0.82, 86, 19, ['marine', 'rifleman', 'rocketeer', 'marine', 'officer', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman'], 'Duelo contra el HMS Plover', '25 de junio de 1859 · 15:30', 'Castiga a las cañoneras con los cañones del fuerte', 2),
      makeWave(20, 0.68, 102, 23, ['marine', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'marine', 'marine'], 'Asalto en el lodazal de estacas', '25 de junio de 1859 · 19:00', 'Destroza la columna de desembarco atrapada en el fango', 3),
      makeWave(24, 0.54, 120, 27, ['marine', 'rifleman', 'marine', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'officer', 'rifleman', 'marine', 'rocketeer', 'marine', 'rifleman', 'marine', 'marine'], 'Sengge Rinchen en las baterías', '25 de junio de 1859 · 20:30', 'Lucha junto al general Sengge Rinchen y hunde las cañoneras', 3),
      makeWave(28, 0.44, 140, 30, ['marine', 'marine', 'rifleman', 'rocketeer', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'officer', 'rocketeer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine', 'officer', 'rifleman', 'marine', 'rocketeer', 'marine', 'rifleman', 'officer', 'marine', 'rifleman', 'marine', 'rifleman', 'marine'], 'La retirada de Sir James Hope', '25 de junio de 1859 · 22:00', 'Completa la victoria de Taku y expulsa a la escuadra', 4),
    ],
    facts: [
      {
        tag: '25 jun 1859 · Victoria Qing',
        text: 'El 25 de junio de 1859, el general mongol Sengge Rinchen (僧格林沁) infligió una severa derrota a la escuadra anglo-francesa del contralmirante Sir James Hope en la boca del río Hai (Peiho). Sus baterías enmascaradas atraparon a las cañoneras británicas contra barreras de hierro y madera.',
        source: 'Second Battle of Taku Forts (25 jun 1859) · Despacho de Sir James Hope',
      },
      {
        tag: 'Cañoneras hundidas',
        text: 'El fuego concentrado de Taku hundió tres cañoneras británicas (HMS Plover, HMS Lee y HMS Kestrel) y dejó varadas a otras tres (Cormorant, Banterer y Starling). El propio contralmirante Hope fue gravemente herido y las bajas aliadas superaron los 430–500 entre muertos y heridos (incluidos 12 muertos y 23 heridos franceses).',
        source: 'Second Battle of Taku Forts (1859) · Royal Navy Admiralty Records',
      },
      {
        tag: 'Epílogo · Agosto de 1860',
        text: 'El desembarco anglo-francés quedó clavado en los fosos de barro y estacas de hierro y se retiró al caer la noche. Sin embargo, el éxito de 1859 llevó a Gran Bretaña y Francia a enviar en agosto de 1860 una expedición mucho mayor (17.000 hombres con cañones rayados Armstrong) que tomó Taku por tierra y avanzó sobre Pekín.',
        source: 'Third Battle of Taku Forts (21 ago 1860) · Segunda Guerra del Opio',
      },
    ],
    radio: [
      { id: 'start', speaker: 'General Sengge Rinchen', text: '¡Esperad a que sus cañoneras choquen con la barrera del río! ¡Abrid todas las troneras!' },
      { id: 'wave2', speaker: 'General Sengge Rinchen', text: '¡El HMS Plover está a tiro! ¡Usad los cañones del parapeto para hundir las cañoneras!' },
      { id: 'officer', speaker: 'Artillero de Taku', text: '¡Su oficial cae en el fango! Las estacas y los fosos detienen su carga.' },
      { id: 'wave3', speaker: 'General Sengge Rinchen', text: 'Sus tropas se hunden hasta la cintura en el barro del Hai He. ¡No dejéis escapar una sola barcaza!' },
      { id: 'lowFort', speaker: 'Artillero de Taku', text: '¡Resisten aún sus morteros! ¡Reforzad las empalizadas de tierra y responded con metralla!' },
    ],
    beats: [
      { id: 'taku-trap', trigger: { type: 'wave', value: 1 }, title: '25 de junio de 1859 · Trampa en el Hai He', text: 'Sengge Rinchen ha sembrado el río de cadenas y estacas. Cuando el contralmirante Hope ordena forzar el paso, las baterías ocultas de Taku abren fuego en cruz.', source: 'Second Battle of Taku Forts (1859)' },
      { id: 'taku-gunboats', trigger: { type: 'wave', value: 3 }, title: 'HMS Plover, Lee y Kestrel al fondo', text: 'Tres cañoneras británicas se hunden en el barro del río y el desembarco anglo-francés fracasa entre fosos inundados, marcando la mayor victoria Qing de las Guerras del Opio.', source: 'Royal Navy Admiralty Records (1859)' },
    ],
    objectives: {
      1: 'Abre fuego al entrar las cañoneras en la trampa',
      2: 'Castiga a las cañoneras con los cañones del fuerte',
      3: 'Destroza la columna de desembarco atrapada en el fango',
      4: 'Lucha junto al general Sengge Rinchen y hunde las cañoneras',
      5: 'Completa la victoria de Taku y expulsa a la escuadra',
    },
    signals: SIGNALS_DEFAULT,
  };

  var MISSIONS = [
    MISSION_CHUENPI,
    MISSION_HUMEN,
    MISSION_CANTON,
    MISSION_ZHENJIANG,
    MISSION_TAKU,
  ];

  var CODEX = [
    {
      category: 'Cronología',
      title: 'Destrucción del opio en Humen (3–25 jun 1839)',
      body: 'El comisario imperial Lin Zexu confiscó 19.187 cajas y 2.119 sacos de opio (~1.150–1.400 toneladas) y los disolvió con agua de mar, sal y cal viva en fosas construidas en Zhenkou. Londres respondió enviando la Expedición Naval de 1840.',
      source: 'MIT Visualizing Cultures · Archivo Qing',
    },
    {
      category: 'Cronología',
      title: 'Chuenpi y el Bogue (ene–feb 1841)',
      body: 'El 7 de enero cayó Shajiao con el debut bélico del vapor de hierro HEIC Nemesis. El 26 de febrero la escuadra de Sir Gordon Bremer forzó las baterías de Weiyuan, Wangtong y Anunghoy, donde murió el almirante Guan Tianpei.',
      source: 'London Gazette n.º 19987 (11 jun 1841)',
    },
    {
      category: 'Cronología',
      title: 'Cantón, Zhenjiang y Tratado de Nankín (1841–1842)',
      body: 'Tras tomar las alturas de Cantón en mayo de 1841 (y el levantamiento campesino de Sanyuanli), Sir Hugh Gough remontó el Yangtsé y tomó Zhenjiang el 21 de julio de 1842. El 29 de agosto se firmó el Tratado de Nankín a bordo del HMS Cornwallis.',
      source: 'Treaty of Nanking (29 ago 1842)',
    },
    {
      category: 'Cronología',
      title: 'Segunda Guerra del Opio · Victoria de Taku (25 jun 1859)',
      body: 'En la boca del río Hai, el príncipe mongol Sengge Rinchen derrotó la escuadra del contralmirante Sir James Hope, hundiendo tres cañoneras británicas (Plover, Lee y Kestrel). En agosto de 1860, una expedición anglo-francesa mayor retomaría los fuertes con artillería rayada Armstrong.',
      source: 'Royal Navy Admiralty Records (1859–1860)',
    },
    {
      category: 'Protagonistas',
      title: 'Almirante Guan Tianpei (关天培, 1781–1841)',
      body: 'Comandante naval de Guangdong. Reforzó la cadena del Bogue y rechazó retirarse el 26 de febrero de 1841, enviando su sello oficial al emperador antes de caer en la batería. El HMS Blenheim le rindió salva fúnebre de minuto.',
      source: 'Archivo Qing · London Gazette (1841)',
    },
    {
      category: 'Protagonistas',
      title: 'General Sengge Rinchen (僧格林沁, 1811–1865)',
      body: 'Príncipe mongol y comandante imperial de las defensas costeras del norte. Su preparación de los Fuertes de Taku con barreras encadenadas, fosos de barro y baterías enmascaradas logró el mayor revés naval británico en China.',
      source: 'Second Battle of Taku Forts (1859)',
    },
    {
      category: 'Armas y Tácticas',
      title: 'Mosquete de mecha Qing, Jingal y Huopao',
      body: 'La infantería Qing empleaba mosquetes de mecha (niaochong), pesados cañones de pared de dos hombres (jingal / taiqiang), trabucos de metralla, sables liuyedao y granadas incendiarias cerámicas de pólvora negra (huopao).',
      source: 'Registros militares de la dinastía Qing',
    },
    {
      category: 'Armas y Tácticas',
      title: 'Vapores de hierro y cohetes Congreve',
      body: 'El HEIC Nemesis (primer buque de guerra oceánico con casco de hierro y calado de solo 1,8 m) revolucionó el combate fluvial al remontar canales prohibidos para los navíos de vela y bombardear con cohetes Congreve.',
      source: 'W. H. Hall · Voyages of the Nemesis (1844)',
    },
  ];

  function getMission(id) {
    for (var i = 0; i < MISSIONS.length; i++) {
      if (MISSIONS[i].id === id) return MISSIONS[i];
    }
    return MISSION_HUMEN;
  }

  function getNextMission(id) {
    for (var i = 0; i < MISSIONS.length; i++) {
      if (MISSIONS[i].id === id) {
        return MISSIONS[i + 1] || null;
      }
    }
    return null;
  }

  return {
    missions: MISSIONS,
    mission: MISSION_HUMEN,
    facts: MISSION_HUMEN.facts,
    codex: CODEX,
    getMission: getMission,
    getNextMission: getNextMission,
  };
})();

if (typeof module !== 'undefined') module.exports = CAMPAIGN;
