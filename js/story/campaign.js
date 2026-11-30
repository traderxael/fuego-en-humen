// Campaign data: the historical frame of "Fuego en Humen".
//
// Everything the game states as history lives here, with its source, so the
// fiction (the player) and the record (the facts) never get mixed up.
// The player is a fictional defender; every date, number and name around him
// is taken from the historical account.
//
// Browser global `CAMPAIGN`; also guarded for Node tooling consistency.

var CAMPAIGN = (function () {
  var MISSION = {
    id: 'humen-1841',
    index: 1,
    title: 'Los fuertes de Humen',
    kicker: 'Primera Guerra del Opio',
    date: '23 – 26 de febrero de 1841',
    place: 'Boca de Humen (el Bogue) · delta del río de la Perla, Guangdong',
    unit: 'Batería de Weiyuan · guarnición de Guangdong, al mando de 关天培',
    playerRole: 'Tirador de la muralla · literado',
    brief: [
      'Lin Zexu ha hecho destruir el opio. Londres ha enviado cañones. Esta vez no es un bergantín: es la escuadra entera, con sus vapores de hierro y su desembarco.',
      'Los fuertes de Humen (la Boca del Tigre) guardan la garganta del río de la Perla: sin ellos, la flota puede subir hasta Cantón. Más de quinientas piezas y miles de defensores frente a doce navíos y vapores de hierro.',
      'Tú estás en la batería de Weiyuan, con el mar a la espalda y el río delante. No ganas la guerra: ganas las horas que la historia tardó en cerrarse.',
    ],
    // The historical record behind the mission.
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
    // Radio and narration lines, keyed to the mission flow.
    radio: [
      {
        id: 'start',
        speaker: 'Sargento Chen',
        text: '¡A la muralla! Los ingleses han tomado la playa. Que nadie abandone su tronera.',
      },
      {
        id: 'wave2',
        speaker: 'Sargento Chen',
        text: 'Traen cañones de campaña. Si no los callamos, nos bombardearán el fuerte desde el mar.',
      },
      {
        id: 'officer',
        speaker: 'Sargento Chen',
        text: '¡Han caído su oficial! Sin cabeza, la columna se rompe sola. ¡Seguid!',
      },
      {
        id: 'wave3',
        speaker: 'Comandante Guan Tianpei',
        text: 'La cadena del río ya no nos protege. Escribid a la autoridad provincial: si Humen cae, cae la puerta de Canton.',
      },
      {
        id: 'lowFort',
        speaker: 'Sargento Chen',
        text: '¡La muralla se abre! Replegad las piezas de la batería norte. ¡Que no se fisgone el fuerte!',
      },
    ],
    // Story beats that land as historical captions during the mission.
    beats: [
      {
        id: 'landing',
        trigger: { type: 'wave', value: 1 },
        title: '23 de febrero de 1841',
        text: 'La escuadra forzando la bocana. El Nemesis y las pinazas buscan el paso posterior de la isla de Anunghoy: si encuentran la espalda de las baterías, la línea entera se vuelve por tierra.',
        source: 'Wikipedia · Battle of the Bogue',
      },
      {
        id: 'artillery',
        trigger: { type: 'kill', value: 'artillery' },
        title: 'Silencio la artillería',
        text: 'Los cañones de la artillería británica castigaban el fuerte desde la playa. Sin cañones enemigos, la muralla aguanta; con ellos, el fuerte cae por dentro.',
        source: 'Engagement Archive · Battle of Humen',
      },
      {
        id: 'officer',
        trigger: { type: 'kill', value: 'officer' },
        title: 'El oficial de la columna',
        text: 'En el parte del mayor Thomas Simson Pratt (London Gazette n.º 19987): 1.037 hombres desembarcados por la espalda, con el mayor Johnstone escalando, el capitán Ellis forzando la puerta, el capitán Duff con el 37.º y el capitán Ince con los Voluntarios de Bengala. Sin guía, el ascenso se convierte en una carrera.',
        source: 'London Gazette n.º 19987 (11 jun 1841) · despacho del mayor T. S. Pratt',
      },
      {
        id: 'assault',
        trigger: { type: 'wave', value: 3 },
        title: '26 de febrero de 1841 · 13:20',
        text: 'Tras el bombardeo, Senhouse desembarca en la batería sur con unos 300 Royal Marines y marineros. La cuerda de la escala choca contra la piedra: por primera vez los ingleses están en la muralla.',
        source: 'Wikipedia · Battle of the Bogue',
      },
      {
        id: 'guan',
        trigger: { type: 'guan', value: 1 },
        title: 'El almirante en su puesto',
        text: '关天培 no suelta el cañón. Un soldado le pide que se retire; se niega —rendirse sería traición— y entrega su sello para que llegue al emperador. Un proyectil lo alcanza allí mismo, con cuatrocientos hombres a su lado. Su cuerpo lo reclamará su familia al día siguiente.',
        source: 'Wikipedia · Guan Tianpei',
      },
    ],
    objectives: {
      1: 'Repele el desembarco de la playa',
      2: 'Silencia la artillería enemiga',
      3: 'Resiste hasta el último asalto',
    },
    // Scoring rewards, in the spirit of a Call of Duty streak system but
    // framed in the language of the garrison.
    signals: [
      { id: 'municion', cost: 300, label: 'Munición de reserva', text: 'Cajas de cartuchos de papel desde el almacén del fuerte.' },
      { id: 'reparar', cost: 500, label: 'Reparar la muralla', text: 'Los zapadores rellenan el parapeto con adobe y cestos de tierra.' },
      { id: 'fuego', cost: 750, label: 'Fuego de cañón de reserva', text: 'Una pieza de la batería sur, cargada y con mecha.' },
    ],
  };

  return {
    missions: [MISSION],
    mission: MISSION,
    facts: MISSION.facts,
  };
})();

if (typeof module !== 'undefined') module.exports = CAMPAIGN;
