import { fitLines } from '../theme';

describe('fitLines', () => {
  it('raises a tight line height for a Bengali face', () => {
    const out = fitLines({ t: { fontFamily: 'NotoSansBengali_800ExtraBold', fontSize: 40, lineHeight: 46 } });
    expect(out.t.lineHeight).toBe(56);
  });

  it('matches iOS PostScript names too', () => {
    const out = fitLines({ t: { fontFamily: 'Vazirmatn-ExtraBold', fontSize: 20, lineHeight: 22 } });
    expect(out.t.lineHeight).toBe(32);
  });

  it('leaves Latin faces, roomy lines and styles without a line height alone', () => {
    const styles = {
      latin: { fontFamily: 'BricolageGrotesque_800ExtraBold', fontSize: 40, lineHeight: 46 },
      roomy: { fontFamily: 'NotoSansBengali_400Regular', fontSize: 16, lineHeight: 30 },
      natural: { fontFamily: 'NotoSansBengali_400Regular', fontSize: 16 },
      box: { flex: 1 },
    };
    expect(fitLines(styles)).toEqual(styles);
  });
});
