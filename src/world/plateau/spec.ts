/** 第四章雷魅的种类和名字（原来这里是 4-1 折多垭口开放盆地的整份关卡数据，已随开放大图删掉，旧数据见 tag open-world-final） */

export type MonsterKind = 'marmot' | 'tiangou' | 'aoyin' | 'leiyak' | 'jufu' | 'manman' | 'liangu' | 'dijiang' | 'qiongqi';

export const MONSTER_NAMES: Record<MonsterKind, string> = {
  marmot: '啸獭', tiangou: '天狗', aoyin: '獓狠', leiyak: '雷牦', jufu: '举父', manman: '蛮蛮', liangu: '连鼓灵', dijiang: '帝江', qiongqi: '穷奇',
};
