/* 属性コード。type: line=線 / area=閉合する線 / point=記号。aci は DXF の色番号 */
(function (root) {
  'use strict';
  const c = (id, name, type, color, aci, extra) => Object.assign({ id, name, type, color, aci }, extra);
  const CODES = [
    c('road', '道路縁', 'line', '#222222', 7), c('walk', '歩道', 'line', '#6a6a6a', 8), c('curb', '縁石', 'line', '#a0522d', 34),
    c('gutter', '側溝', 'line', '#0077c8', 5, { dash: [10, 4] }), c('house', '建物', 'area', '#c62828', 1),
    c('wall', '塀・擁壁', 'line', '#7b3f00', 32, { dash: [14, 3, 3, 3] }), c('fence', 'フェンス', 'line', '#8e24aa', 6, { dash: [6, 6] }),
    c('rail', 'ガードレール', 'line', '#00838f', 4, { dash: [2, 5] }), c('slopet', '法肩', 'line', '#2e7d32', 3),
    c('slopeb', '法尻', 'line', '#2e7d32', 3, { dash: [5, 5] }), c('water', '水涯線', 'line', '#0288d1', 5),
    c('veg', '植生界', 'line', '#558b2f', 62, { dash: [2, 4] }), c('bound', '境界線', 'line', '#d81b60', 6, { dash: [16, 4, 3, 4] }),
    c('spot', '標高点', 'point', '#222222', 7, { sym: 'dot' }), c('pole', '電柱', 'point', '#c62828', 1, { sym: 'pole' }),
    c('light', '街灯', 'point', '#ef6c00', 30, { sym: 'star' }), c('mh', 'マンホール', 'point', '#0077c8', 5, { sym: 'ring' }),
    c('masu', '桝', 'point', '#0077c8', 5, { sym: 'sq' }), c('hyd', '消火栓', 'point', '#c62828', 1, { sym: 'ringdot' }),
    c('sign', '標識', 'point', '#6a1b9a', 6, { sym: 'tri' }), c('tree', '樹木', 'point', '#2e7d32', 3, { sym: 'tree' }),
    c('stake', '境界杭', 'point', '#d81b60', 6, { sym: 'sqx' }), c('misc', 'その他', 'point', '#555555', 8, { sym: 'cross' })
  ];
  root.CODES = CODES;
})(this);
