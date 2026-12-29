// 수행일지 — 한국 음력·절기 계산 (외부 라이브러리 없음, 오프라인 동작)
// · 음력 변환 표: 한국천문연구원(KASI) 음양력 자료 기반 공개 표 (한국테라와다불교
//   usingsky/korean_lunar_calendar_py, KARI 기준) — 1900~2050년
// · 동지: 한국천문연구원 24기 입기 시각(1920-2100, 2026-12-17 판) 2024~2035년 표 +
//   그 밖의 해는 태양 겉보기 황경 270° 천문 계산(미어스 저정밀 태양 위치식)
(function () {
  'use strict';

  const BASE = 1000;
  const MIN_YEAR = 1900, MAX_YEAR = 2050;

const LUNAR_DATA = [
  0x82c60a57, 0x82fec52b, 0x82c40d2a, 0x82c60d55, 0xc30095ad, 0x82c4056a, 0x82c6096d, 0x830054dd, 0xc2c404ad, 0x82c40a4d,
  0x83002e4d, 0x82c40b26, 0xc300ab56, 0x82c60ad5, 0x82c4035a, 0x8300697a, 0xc2c6095b, 0x82c4049b, 0x83004a9b, 0x82c40a4b,
  0xc301caa5, 0x82c406aa, 0x82c60ad5, 0x830092dd, 0xc2c402b5, 0x82c60957, 0x82fe54ae, 0x82c60c97, 0xc2c4064b, 0x82ff254a,
  0x82c60da9, 0x8300a6b6, 0xc2c6066d, 0x82c4026e, 0x8301692e, 0x82c4092e, 0xc2c40c96, 0x83004d95, 0x82c40d4a, 0x8300cd69,
  0xc2c40b58, 0x82c80d6b, 0x8301926b, 0x82c4025d, 0xc2c4092b, 0x83005aab, 0x82c40a95, 0x82c40b4a, 0xc3021eab, 0x82c402d5,
  0x8301b55a, 0x82c604bb, 0xc2c4025b, 0x83007537, 0x82c4052b, 0x82c40695, 0xc3003755, 0x82c406aa, 0x8303cab5, 0x82c40275,
  0xc2c404b6, 0x83008a5e, 0x82c40a56, 0x82c40d26, 0xc3005ea6, 0x82c60d55, 0x82c405aa, 0x83001d6a, 0xc2c6096d, 0x8300b4af,
  0x82c4049d, 0x82c40a4d, 0xc3007d2d, 0x82c40aa6, 0x82c60b55, 0x830045d5, 0xc2c4035a, 0x82c6095d, 0x83011173, 0x82c4045b,
  0xc3009a4f, 0x82c4064b, 0x82c40aa5, 0x83006b69, 0xc2c606b5, 0x82c402da, 0x83002ab6, 0x82c60937, 0xc2fec497, 0x82c60c97,
  0x82c4064b, 0x82fe86aa, 0xc2c60da5, 0x82c405b4, 0x83034a6d, 0x82c402ae, 0xc2c40e61, 0x83002d2e, 0x82c40c96, 0x83009d4d,
  0x82c40d4a, 0x82c60d65, 0x83016595, 0x82c6055d, 0xc2c4026d, 0x83002a5d, 0x82c4092b, 0x8300aa97, 0xc2c40a95, 0x82c40b4a,
  0x83008b5a, 0x82c60ad5, 0xc2c6055b, 0x830042b7, 0x82c40457, 0x82c4052b, 0xc3001d2b, 0x82c40695, 0x8300972d, 0x82c405aa,
  0xc2c60ab5, 0x830054ed, 0x82c404b6, 0x82c60a57, 0xc2ff344e, 0x82c40d26, 0x8301be92, 0x82c60d55, 0xc2c405aa, 0x830089ba,
  0x82c6096d, 0x82c404ae, 0xc3004a9d, 0x82c40a4d, 0x82c40d25, 0x83002f25, 0xc2c40b54, 0x8303ad69, 0x82c402da, 0x82c6095d,
  0xc301649b, 0x82c4049b, 0x82c40a4b, 0x83004b4b, 0xc2c406a5, 0x8300bb53, 0x82c406b4, 0x82c60ab6, 0xc3018956, 0x82c60997,
  0x82c40497, 0x83004697, 0xc2c4054b, 0x82fec6a5, 0x82c60da5, 0x82c405ac, 0xc303aab5, 0x82c4026e, 0x82c4092e, 0x83006cae,
  0xc2c40c96, 0x82c40d4a, 0x83002f4a, 0x82c60d55, 0xc300b56b, 0x82c6055b, 0x82c4025d, 0x8300793d, 0xc2c40927, 0x82c40a95,
  0x83015d15, 0x82c40b4a, 0xc2c60b55, 0x830112d5, 0x82c604db, 0x82fe925e, 0xc2c60a57, 0x82c4052b, 0x83006aab, 0x82c40695,
  0xc2c406aa, 0x83003baa, 0x82c60ab5, 0x8300b4b7, 0xc2c404ae, 0x82c60a57, 0x82fe752e, 0x82c40d26, 0xc2c60e93, 0x830056d5,
  0x82c405aa, 0x82c609b5, 0xc300256d, 0x82c404ae, 0x8301aa4d, 0x82c40a4d, 0xc2c40d26, 0x83006d65, 0x82c40b52, 0x82c60d6a,
  0xc30026da, 0x82c6095d, 0x8301c49d, 0x82c4049b, 0xc2c40a4b, 0x83008aab, 0x82c406a5, 0x82c40b54, 0xc3004bb4, 0x82c60ab6,
  0x82c6095b, 0x83002537, 0xc2c40497, 0x8300964f, 0x82c4054b, 0x82c406a5, 0xc30176c5, 0x82c405ac, 0x82c60ab6, 0x8301386e,
  0xc2c4092e, 0x8300cc97, 0x82c40c96, 0x82c40d4a, 0xc3008daa, 0x82c60b55, 0x82c4056a, 0x83025adb, 0xc2c4025d, 0x82c4092e,
  0x83002d2b, 0x82c40a95, 0xc3009d4d, 0x82c40b2a, 0x82c60b55, 0x83007575, 0xc2c404da, 0x82c60a5b, 0x83004557, 0x82c4052b,
  0xc301ca93, 0x82c40693, 0x82c406aa, 0x83008ada, 0xc2c60ae5, 0x82c404b6, 0x83004aae, 0x82c60a57, 0xc2c40527, 0x82ff2526,
  0x82c60e53, 0x8300a6cb, 0xc2c405aa, 0x82c605ad, 0x830164ad, 0x82c404ae, 0xc2c40a4e, 0x83004d4d, 0x82c40d26, 0x8300bd53,
  0xc2c40b52, 0x82c60b6a, 0x8301956a, 0x82c60557, 0xc2c4049d, 0x83015a1b, 0x82c40a4b, 0x82c40aa5, 0xc3001ea5, 0x82c40b52,
  0x8300bb5a, 0x82c60ab6, 0xc2c6095b, 0x830064b7, 0x82c40497, 0x82c4064b, 0xc300374b, 0x82c406a5, 0x8300b6b3, 0x82c405ac,
  0xc2c60ab6, 0x830182ad, 0x82c4049e, 0x82c40a4d, 0xc3005d4b, 0x82c40b25, 0x82c40b52, 0x83012e52, 0xc2c60b5a, 0x8300a95e,
  0x82c6095b, 0x82c4049b, 0xc3006a57, 0x82c40a4b, 0x82c40aa5, 0x83004ba5, 0xc2c406d4, 0x8300cad6, 0x82c60ab6, 0x82c60937,
  0x8300849f, 0x82c40497, 0x82c4064b, 0x82fe56ca, 0xc2c60da5, 0x82c405aa, 0x83001d6c, 0x82c60a6e, 0xc300b92f, 0x82c4092e,
  0x82c40c96, 0x83007d55, 0xc2c40d4a, 0x82c60d55, 0x83013555, 0x82c4056a, 0xc2c60a6d, 0x83001a5d, 0x82c4092b, 0x83008a5b,
  0xc2c40a95, 0x82c40b2a, 0x83015b2a, 0x82c60ad5, 0xc2c404da, 0x83001cba, 0x82c60a57, 0x8300952f, 0xc2c40527, 0x82c40693,
  0x830076b3, 0x82c406aa, 0xc2c60ab5, 0x83003575, 0x82c404b6, 0x8300ca67, 0xc2c40a2e, 0x82c40d16, 0x83008e96, 0x82c40d4a,
  0xc2c60daa, 0x830055ea, 0x82c6056d, 0x82c404ae, 0xc301285d, 0x82c40a2d, 0x8300ad17, 0x82c40aa5, 0xc2c40b52, 0x83007d74,
  0x82c60ada, 0x82c6055d, 0xc300353b, 0x82c4045b, 0x82c40a2b, 0x83011a2b, 0xc2c40aa5, 0x83009b55, 0x82c406b2, 0x82c60ad6,
  0xc3015536, 0x82c60937, 0x82c40457, 0x83003a57, 0xc2c4052b, 0x82feaaa6, 0x82c60d95, 0x82c405aa, 0xc3017aac, 0x82c60a6e,
  0x82c4052e, 0x83003cae, 0xc2c40a56, 0x8300bd2b, 0x82c40d2a, 0x82c60d55, 0xc30095ad, 0x82c4056a, 0x82c60a6d, 0x8300555d,
  0xc2c4052b, 0x82c40a8d, 0x83002e55, 0x82c40b2a, 0xc300ab56, 0x82c60ad5, 0x82c404da, 0x83006a7a, 0xc2c60a57, 0x82c4051b,
  0x83014a17, 0x82c40653, 0xc301c6a9, 0x82c405aa, 0x82c60ab5, 0x830092bd, 0xc2c402b6, 0x82c60a37, 0x82fe552e, 0x82c40d16,
  0x82c60e4b, 0x82fe3752, 0x82c60daa, 0x8301b5b4, 0xc2c6056d, 0x82c402ae, 0x83007a3d, 0x82c40a2d, 0xc2c40d15, 0x83004d95,
  0x82c40b52, 0x8300cb69, 0xc2c60ada, 0x82c6055d, 0x8301925b, 0x82c4045b, 0xc2c40a2b, 0x83005aab, 0x82c40a95, 0x82c40b52,
  0xc3001eaa, 0x82c60ab6, 0x8300c55b, 0x82c604b7, 0xc2c40457, 0x83007537, 0x82c4052b, 0x82c40695, 0xc3014695, 0x82c405aa,
  0x8300cab5, 0x82c60a6e, 0xc2c404ae, 0x83008a5e, 0x82c40a56, 0x82c40d2a, 0xc3006eaa, 0x82c60d55, 0x82c4056a, 0x8301295a,
  0xc2c6095d, 0x8300b4af, 0x82c4049b, 0x82c40a4d, 0xc3007d2d, 0x82c40b2a, 0x82c60b55, 0x830045d5, 0xc2c402da, 0x82c6095b,
  0x83011157, 0x82c4049b, 0xc3009a4f, 0x82c4064b, 0x82c406a9, 0x83006aea, 0xc2c606b5, 0x82c402b6, 0x83002aae, 0x82c60937,
  0xc2ffb496, 0x82c40c96, 0x82c60e4b, 0x82fe76b2, 0xc2c60daa, 0x82c605ad, 0x8300336d, 0x82c4026e, 0xc2c4092e, 0x83002d2d,
  0x82c40c95, 0x83009d4d, 0xc2c40b4a, 0x82c60b69, 0x8301655a, 0x82c6055b, 0xc2c4025d, 0x83002a5b, 0x82c4092b, 0x8300aa97,
  0xc2c40695, 0x82c4074a, 0x83008b5a, 0x82c60ab6, 0xc2c6053b, 0x830042b7, 0x82c40257, 0x82c4052b, 0xc3001d2b, 0x82c40695,
  0x830096ad, 0x82c405aa, 0xc2c60ab5, 0x830054ed, 0x82c404ae, 0x82c60a57, 0xc2ff344e, 0x82c40d2a, 0x8301bd94, 0x82c60b55,
  0x82c4056a, 0x8300797a, 0x82c6095d, 0x82c404ae, 0xc3004a9b, 0x82c40a4d, 0x82c40d25, 0x83011aaa, 0xc2c60b55, 0x8300956d,
  0x82c402da, 0x82c6095b, 0xc30054b7, 0x82c40497, 0x82c40a4b, 0x83004b4b, 0xc2c406a9, 0x8300cad5, 0x82c605b5, 0x82c402b6,
  0xc300895e, 0x82c6092f, 0x82c40497, 0x82fe4696, 0xc2c40d4a, 0x8300cea5, 0x82c60d69, 0x82c6056d, 0xc301a2b5, 0x82c4026e,
  0x82c4092e, 0x83006cad, 0xc2c40c95, 0x82c40d4a, 0x83002f4a, 0x82c60b59, 0xc300c56d, 0x82c6055b, 0x82c4025d, 0x8300793b,
  0xc2c4092b, 0x82c40a95, 0x83015b15, 0x82c406ca, 0xc2c60ad5, 0x830112b6, 0x82c604bb, 0x8300925f, 0xc2c40257, 0x82c4052b,
  0x82fe6aaa, 0x82c60e95, 0xc2c406aa, 0x83003baa, 0x82c60ab5, 0x8300b4b7, 0xc2c404ae, 0x82c60a57, 0x82fe752d, 0x82c40d26,
  0xc2c60d95, 0x830055d5, 0x82c4056a, 0x82c6096d, 0xc300255d, 0x82c404ae, 0x8300aa4f, 0x82c40a4d, 0xc2c40d25, 0x83006d69,
  0x82c60b55, 0x82c4035a, 0xc3002aba, 0x82c6095b, 0x8301c49b, 0x82c40497, 0xc2c40a4b, 0x83008b2b, 0x82c406a5, 0x82c406d4,
  0xc3034ab5, 0x82c402b6, 0x82c60937, 0x8300252f, 0xc2c40497, 0x82fe964e, 0x82c40d4a, 0x82c60ea5, 0xc30166a9, 0x82c6056d,
  0x82c402b6, 0x8301385e, 0xc2c4092e, 0x8300bc97, 0x82c40a95, 0x82c40d4a, 0xc3008daa, 0x82c60b4d, 0x82c6056b, 0x830042db,
  0xc2c4025d, 0x82c4092d, 0x83002d2b, 0x82c40a95, 0xc3009b4d, 0x82c406aa, 0x82c60ad5, 0x83006575, 0xc2c604bb, 0x82c4025b,
  0x83013457, 0x82c4052b, 0xc2ffba94, 0x82c60e95, 0x82c406aa, 0x83008ada, 0xc2c609b5, 0x82c404b6, 0x83004aae, 0x82c60a4f,
  0xc2c20526, 0x83012d26, 0x82c60d55, 0x8301a5a9, 0xc2c4056a, 0x82c6096d, 0x8301649d, 0x82c4049e, 0xc2c40a4d, 0x83004d4d,
  0x82c40d25, 0x8300bd53, 0xc2c40b54, 0x82c60b5a, 0x8301895a, 0x82c6095b, 0xc2c4049b, 0x83004a97, 0x82c40a4b, 0x82c40aa5,
  0xc3001ea5, 0x82c406d4, 0x8302badb, 0x82c402b6, 0xc2c60937, 0x830064af, 0x82c40497, 0x82c4064b, 0xc2fe374a, 0x82c60da5,
  0x8300b6b5, 0x82c6056d, 0xc2c402ae, 0x8300793e, 0x82c4092e, 0x82c40c96, 0xc3015d15, 0x82c40d4a, 0x82c60da5, 0x83013555,
  0xc2c4056a, 0x83007a7a, 0x82c60a5d, 0x82c4092d, 0xc3006aab, 0x82c40a95, 0x82c40b4a, 0x83004baa, 0xc2c60ad5, 0x82c4055a,
  0x830128ba, 0x82c60a5b, 0xc3007537, 0x82c4052b, 0x82c40693, 0x83015715, 0xc2c406aa, 0x82c60ad5, 0x830035b5, 0x82c404b6,
  0xc3008a5e, 0x82c40a4e, 0x82c40d26, 0x83006ea6, 0xc2c40d52, 0x82c60daa, 0x8301466a, 0x82c6056d, 0xc2c404ae, 0x83003a9d,
  0x82c40a4d, 0x83007d2b, 0xc2c40b25, 0x82c40d52, 0x83015d54, 0x82c60b5a, 0xc2c6055d, 0x8300355b, 0x82c4049b, 0x83007657,
  0x82c40a4b, 0x82c40aa5, 0x83006b65, 0x82c406d2, 0xc2c60ada, 0x830045b6, 0x82c60937, 0x82c40497, 0xc3003697, 0x82c4064d,
  0x82fe76aa, 0x82c60da5, 0xc2c405aa, 0x83005aec, 0x82c60aae, 0x82c4092e, 0xc3003d2e, 0x82c40c96, 0x83018d45, 0x82c40d4a,
  0xc2c60d55, 0x83016595, 0x82c4056a, 0x82c60a6d, 0xc300455d, 0x82c4052d, 0x82c40a95, 0x83013c95, 0xc2c40b4a, 0x83017b4a,
  0x82c60ad5, 0x82c4055a, 0xc3015a3a, 0x82c60a5b, 0x82c4052b, 0x83014a17, 0xc2c40693, 0x830096ab, 0x82c406aa, 0x82c60ab5,
  0xc30064f5, 0x82c404b6, 0x82c60a57, 0x82fe452e, 0xc2c40d16, 0x82c60e93, 0x82fe3752, 0x82c60daa, 0xc30175aa, 0x82c6056d,
  0x82c404ae, 0x83015a1d, 0xc2c40a2d, 0x82c40d15, 0x83004da5, 0x82c40b52, 0xc3009d6a, 0x82c60ada, 0x82c6055d, 0x8301629b,
  0xc2c4045b, 0x82c40a2b, 0x83005b2b, 0x82c40a95, 0xc2c40b52, 0x83012ab2, 0x82c60ad6, 0x83017556, 0xc2c60537, 0x82c40457,
  0x83005657, 0x82c4052b, 0xc2c40695, 0x83003795, 0x82c405aa, 0x8300aab6, 0xc2c60a6d, 0x82c404ae, 0x83006a6e, 0x82c40a56,
  0xc2c40d2a, 0x83005eaa, 0x82c60d55, 0x82c405aa, 0xc3003b6a, 0x82c60a6d, 0x830074bd, 0x82c404ab, 0xc2c40a8d, 0x83005d55,
  0x82c40b2a, 0x82c60b55, 0xc30045d5, 0x82c404da, 0x82c6095d, 0x83002557, 0xc2c4049b, 0x83006a97, 0x82c4064b, 0x82c406a9,
  0x83004baa, 0x82c606b5, 0x82c402ba, 0x83002ab6, 0xc2c60937, 0x82fe652e, 0x82c40d16, 0x82c60e4b, 0xc2fe56d2, 0x82c60da9,
  0x82c605b5, 0x8300336d, 0xc2c402ae, 0x82c40a2e, 0x83002e2d, 0x82c40c95, 0xc3006d55, 0x82c40b52, 0x82c60b69, 0x830045da,
  0xc2c6055d, 0x82c4025d, 0x83003a5b, 0x82c40a2b, 0xc3017a8b, 0x82c40a95, 0x82c40b4a, 0x83015b2a, 0xc2c60ad5, 0x82c6055b,
  0x830042b7, 0x82c40257, 0xc300952f, 0x82c4052b, 0x82c40695, 0x830066d5, 0xc2c405aa, 0x82c60ab5, 0x8300456d, 0x82c404ae,
  0xc2c60a57, 0x82ff3456, 0x82c40d2a, 0x83017e8a, 0xc2c60d55, 0x82c405aa, 0x83005ada, 0x82c6095d, 0xc2c404ae, 0x83004aab,
  0x82c40a4d, 0x83008d2b, 0xc2c40b29, 0x82c60b55, 0x83007575, 0x82c402da, 0xc2c6095d, 0x830054d7, 0x82c4049b, 0x82c40a4b,
  0xc3013a4b, 0x82c406a9, 0x83008ad9, 0x82c606b5, 0xc2c402b6, 0x83015936, 0x82c60937, 0x82c40497, 0xc2fe4696, 0x82c40e4a,
  0x8300aea6, 0x82c60da9, 0xc2c605ad, 0x830162ad, 0x82c402ae, 0x82c4092e, 0xc3005cad, 0x82c40c95, 0x82c40d4a, 0x83013d4a,
  0xc2c60b69, 0x8300757a, 0x82c6055b, 0x82c4025d, 0xc300595b, 0x82c4092b, 0x82c40a95, 0x83004d95, 0xc2c40b4a, 0x82c60b55,
  0x830026d5, 0x82c6055b, 0xc3006277, 0x82c40257, 0x82c4052b, 0x82fe5aaa, 0xc2c60e95, 0x82c406aa, 0x83003baa, 0x82c60ab5,
  0x830084bd, 0x82c404ae, 0x82c60a57, 0x82fe554d, 0xc2c40d26, 0x82c60d95, 0x83014655, 0x82c4056a, 0xc2c609ad, 0x8300255d,
  0x82c404ae, 0x83006a5b, 0xc2c40a4d, 0x82c40d25, 0x83005da9, 0x82c60b55, 0xc2c4056a, 0x83002ada, 0x82c6095d, 0x830074bb,
  0xc2c4049b, 0x82c40a4b, 0x83005b4b, 0x82c406a9, 0xc2c40ad4, 0x83024bb5, 0x82c402b6, 0x82c6095b, 0xc3002537, 0x82c40497,
  0x82fe6656, 0x82c40e4a, 0xc2c60ea5, 0x830156a9, 0x82c605b5, 0x82c402b6, 0xc30138ae, 0x82c4092e, 0x83017c8d, 0x82c40c95,
  0xc2c40d4a, 0x83016d8a, 0x82c60b69, 0x82c6056d, 0xc301425b, 0x82c4025d, 0x82c4092d, 0x83002d2b, 0xc2c40a95, 0x83007d55,
  0x82c40b4a, 0x82c60b55, 0xc3015555, 0x82c604db, 0x82c4025b, 0x83013857, 0xc2c4052b, 0x83008a9b, 0x82c40695, 0x82c406aa,
  0xc3006aea, 0x82c60ab5, 0x82c404b6, 0x83004aae, 0xc2c60a57, 0x82c40527, 0x82fe3726, 0x82c60d95, 0xc30076b5, 0x82c4056a,
  0x82c609ad, 0x830054dd, 0xc2c404ae, 0x82c40a4e, 0x83004d4d, 0x82c40d25, 0xc3008d59, 0x82c40b54, 0x82c60d6a, 0x8301695a,
  0xc2c6095b, 0x82c4049b, 0x83004a9b, 0x82c40a4b, 0xc300ab27, 0x82c406a5, 0x82c406d4, 0x83026b75, 0xc2c402b6, 0x82c6095b,
  0x830054b7, 0x82c40497, 0xc2c4064b, 0x82fe374a, 0x82c60ea5, 0x830086d9, 0xc2c605ad, 0x82c402b6, 0x8300596e, 0x82c4092e,
  0xc2c40c96, 0x83004e95, 0x82c40d4a, 0x82c60da5, 0xc3002755, 0x82c4056c, 0x83027abb, 0x82c4025d, 0xc2c4092d, 0x83005cab,
  0x82c40a95, 0x82c40b4a, 0xc3013b4a, 0x82c60b55, 0x8300955d, 0x82c404ba, 0xc2c60a5b, 0x83005557, 0x82c4052b, 0x82c40a95,
  0xc3004b95, 0x82c406aa, 0x82c60ad5, 0x830026b5, 0xc2c404b6, 0x83006a6e, 0x82c60a57, 0x82c40527, 0xc2fe56a6, 0x82c60d93,
  0x82c405aa, 0x83003b6a, 0xc2c6096d, 0x8300b4af, 0x82c404ae, 0x82c40a4d, 0xc3016d0d, 0x82c40d25, 0x82c40d52, 0x83005dd4,
  0xc2c60b6a, 0x82c6096d, 0x8300255b, 0x82c4049b, 0xc3007a57, 0x82c40a4b, 0x82c40b25, 0x83015b25, 0xc2c406d4, 0x82c60ada,
  0x830138b6,
];

  // ---------- 표 읽기 도우미 ----------
  function lunarData(y) { return LUNAR_DATA[y - BASE]; }
  function leapMonth(y) { return (lunarData(y) >> 12) & 0x0F; }
  function monthDays(y, m, isLeap) {
    const d = lunarData(y);
    if (isLeap && leapMonth(y) === m) return ((d >> 16) & 1) ? 30 : 29;
    return ((d >> (12 - m)) & 1) ? 30 : 29;
  }
  function yearDays(y) { return (lunarData(y) >> 17) & 0x1FF; }
  function isSolarLeap(y) { return ((lunarData(y) >> 30) & 1) > 0; }
  const SOLAR_M = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function solarDays(y, m) { return (m === 2 && isSolarLeap(y)) ? 29 : SOLAR_M[m - 1]; }

  const cumLunar = [], cumSolar = [];
  (function () {
    let a = 0, b = 0;
    for (let y = BASE; y <= MAX_YEAR; y++) {
      a += yearDays(y); cumLunar.push(a);
      let sd = 0; for (let m = 1; m <= 12; m++) sd += solarDays(y, m);
      b += sd; cumSolar.push(b);
    }
    // 기준 해 이전(1000~) 값은 0으로 채움 (접근 범위 1900~2050만 사용)
  })();
  function lunarBeforeYear(y) { return (y >= BASE && y <= MAX_YEAR) ? cumLunar[y - BASE] : (y < BASE ? 0 : cumLunar[MAX_YEAR - BASE]); }
  function solarBeforeYear(y) { return (y >= BASE && y <= MAX_YEAR) ? cumSolar[y - BASE] : (y < BASE ? 0 : cumSolar[MAX_YEAR - BASE]); }
  function daysBeforeMonth(y, month, includeLeap) {
    let days = 0;
    for (let m = 1; m <= month; m++) days += monthDays(y, m, false);
    if (includeLeap) {
      const lm = leapMonth(y);
      if (lm > 0 && lm <= month) days += monthDays(y, lm, true);
    }
    return days;
  }
  function lunarAbs(y, m, d, isLeap) {
    let days = lunarBeforeYear(y - 1) + daysBeforeMonth(y, m - 1, true) + d;
    if (isLeap && leapMonth(y) === m) days += monthDays(y, m, false);
    return days;
  }
  function solarBeforeMonth(y, month) {
    let days = 0;
    for (let m = 1; m <= month; m++) days += solarDays(y, m);
    return days;
  }
  function solarAbs(y, m, d) {
    return solarBeforeYear(y - 1) + solarBeforeMonth(y, m - 1) + d - 43;
  }

  // ---------- 양력 → 음력 ----------
  function solarToLunar(y, m, d) {
    if (typeof y === 'string') { const p = y.split('-').map(Number); y = p[0]; m = p[1]; d = p[2]; }
    if (!(y >= 1900 && y <= 2050)) return null;
    if (!(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
    const abs = solarAbs(y, m, d);
    const ly = abs >= lunarAbs(y, 1, 1, false) ? y : y - 1;
    if (ly < MIN_YEAR) return null;
    let isLeap = false, lm = 0, ld = 0;
    for (let month = 12; month >= 1; month--) {
      const start = lunarAbs(ly, month, 1, false);
      if (abs >= start) {
        lm = month;
        if (leapMonth(ly) === month) isLeap = abs >= lunarAbs(ly, month, 1, true);
        ld = abs - lunarAbs(ly, lm, 1, isLeap) + 1;
        break;
      }
    }
    if (!lm) return null;
    return { y: ly, m: lm, d: ld, isLeap: isLeap };
  }

  // ---------- 음력 → 양력 ----------
  function lunarToSolar(y, m, d, isLeap) {
    if (!(y >= MIN_YEAR && y <= MAX_YEAR)) return null;
    if (!(m >= 1 && m <= 12) || !(d >= 1)) return null;
    isLeap = !!isLeap;
    if (isLeap && leapMonth(y) !== m) return null;
    if (d > monthDays(y, m, isLeap)) return null;
    const abs = lunarAbs(y, m, d, isLeap);
    let sy = abs < solarAbs(y + 1, 1, 1) ? y : y + 1;
    for (let month = 12; month >= 1; month--) {
      const start = solarAbs(sy, month, 1);
      if (abs >= start) {
        const sd = abs - start + 1;
        if (sy > MAX_YEAR && month > 12) return null;
        return { y: sy, m: month, d: sd };
      }
    }
    return null;
  }

  function pad(n) { return String(n).padStart(2, '0'); }
  function lunarText(l) {
    if (!l) return '';
    return (l.isLeap ? '윤' : '') + l.m + '월 ' + l.d + '일';
  }
  function lunarShort(l) {
    if (!l) return '';
    return (l.isLeap ? '윤' : '') + l.m + '.' + l.d;
  }

  // ---------- 동지 (KASI 24기 표 2024~2035 + 천문 계산 fallback) ----------
  const DONGJI_TABLE = {
    2024: '2024-12-21', 2025: '2025-12-22', 2026: '2026-12-22', 2027: '2027-12-22',
    2028: '2028-12-21', 2029: '2029-12-21', 2030: '2030-12-22', 2031: '2031-12-22',
    2032: '2032-12-21', 2033: '2033-12-21', 2034: '2034-12-22', 2035: '2035-12-22'
  };

  // 미어스(Meeus) 저정밀 태양 겉보기 황경(도)
  function sunApparentLong(ms) {
    const jd = ms / 86400000 + 2440587.5;
    const T = (jd - 2451545.0) / 36525;
    const rad = Math.PI / 180;
    const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
    const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M * rad)
      + (0.019993 - 0.000101 * T) * Math.sin(2 * M * rad)
      + 0.000289 * Math.sin(3 * M * rad);
    const omega = 125.04 - 1934.136 * T;
    let lam = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * rad);
    lam = ((lam % 360) + 360) % 360;
    return lam;
  }
  // 해당 양력 해 12월의 동지 날짜 (KST) — 표에 없으면 천문 계산
  function dongjiDate(year) {
    if (DONGJI_TABLE[year]) return DONGJI_TABLE[year];
    return dongjiAstro(year);
  }
  // 천문 계산(미어스 저정밀) — 표가 없는 해의 대체 계산
  function dongjiAstro(year) {
    // 12월 19~24일 사이에서 겉보기 황경 270°가 되는 순간을 이분법으로 찾는다
    let lo = Date.UTC(year, 11, 19, 0, 0) - 9 * 3600000; // KST 12-19 00:00 → UTC
    let hi = Date.UTC(year, 11, 24, 0, 0) - 9 * 3600000; // KST 12-24 00:00 → UTC
    function f(ms) { let l = sunApparentLong(ms) - 270; if (l > 180) l -= 360; if (l < -180) l += 360; return l; }
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) < 0) lo = mid; else hi = mid;
    }
    const kst = new Date((lo + hi) / 2 + 9 * 3600000);
    return kst.getUTCFullYear() + '-' + pad(kst.getUTCMonth() + 1) + '-' + pad(kst.getUTCDate());
  }

  // ---------- 불교 재일·명절 8종 ----------
  // 1) 초하루 2) 보름 3) 지장재일 4) 초파일 5) 백중 6) 성도재일 7) 열반재일 8) 동지
  const OBSERVANCES = [
    { id: 'choru', name: '초하루', short: '초하루', lunar: true, rule: function (l) { return !l.isLeap && l.d === 1; } },
    { id: 'boreum', name: '보름', short: '보름', lunar: true, rule: function (l) { return !l.isLeap && l.d === 15; } },
    { id: 'jijang', name: '지장재일', short: '지장', lunar: true, rule: function (l) { return !l.isLeap && l.d === 18; } },
    { id: 'chopail', name: '초파일', short: '초파일', lunar: true, rule: function (l) { return !l.isLeap && l.m === 4 && l.d === 8; } },
    { id: 'baekjung', name: '백중', short: '백중', lunar: true, rule: function (l) { return !l.isLeap && l.m === 7 && l.d === 15; } },
    { id: 'seongdo', name: '성도재일', short: '성도', lunar: true, rule: function (l) { return !l.isLeap && l.m === 12 && l.d === 8; } },
    { id: 'yeolban', name: '열반재일', short: '열반', lunar: true, rule: function (l) { return !l.isLeap && l.m === 2 && l.d === 15; } },
    { id: 'dongji', name: '동지', short: '동지', lunar: false, rule: function (l, dayStr, y) { return dongjiDate(y) === dayStr; } }
  ];

  // 그날의 재일·명절 배열 [{id, name, short}]
  function observancesOn(dayStr) {
    const p = String(dayStr).split('-').map(Number);
    const y = p[0], m = p[1], d = p[2];
    const l = solarToLunar(y, m, d);
    const out = [];
    OBSERVANCES.forEach(function (o) {
      if (o.lunar) { if (l && o.rule(l)) out.push({ id: o.id, name: o.name, short: o.short }); }
      else if (o.rule(l, dayStr, y)) out.push({ id: o.id, name: o.name, short: o.short });
    });
    return out;
  }

  // 양력 날짜의 다음 재일·명절을 찾는다 (오늘 포함 다음 것부터, 최대 400일)
  function nextObservances(fromDay, limit) {
    const p = String(fromDay).split('-').map(Number);
    const base = Date.UTC(p[0], p[1] - 1, p[2]);
    const out = [];
    const lim = limit || 3;
    for (let i = 0; i < 400 && out.length < lim; i++) {
      const dt = new Date(base + i * 86400000);
      const s = dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
      const obs = observancesOn(s);
      if (obs.length) out.push({ day: s, diff: i, items: obs });
    }
    return out;
  }

  window.Lunar = {
    MIN_YEAR: MIN_YEAR, MAX_YEAR: MAX_YEAR,
    solarToLunar: solarToLunar, lunarToSolar: lunarToSolar,
    lunarText: lunarText, lunarShort: lunarShort,
    leapMonth: leapMonth, monthDays: monthDays,
    dongjiDate: dongjiDate, dongjiAstro: dongjiAstro, DONGJI_TABLE: DONGJI_TABLE,
    OBSERVANCES: OBSERVANCES, observancesOn: observancesOn, nextObservances: nextObservances
  };
})();
