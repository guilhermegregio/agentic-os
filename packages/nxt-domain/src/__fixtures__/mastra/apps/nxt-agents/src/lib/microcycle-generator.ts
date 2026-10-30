import { generate as genBeginer, render as renBeginer } from 'nxt-lift-beginer-script';
import {
  generate as genBeginerLesao,
  render as renBeginerLesao,
} from 'nxt-lift-beginer-lesao-script';
import { generate as genInter, render as renInter } from 'nxt-lift-intermediate-script';
import { generate as genInterLesao, render as renInterLesao } from 'nxt-lift-intermediate-lesao-script';
import { generate as genAdv, render as renAdv } from 'nxt-lift-advanced-script';
import { generate as genAdvLesao, render as renAdvLesao } from 'nxt-lift-advanced-lesao-script';
import { render as renWarmup } from 'nxt-lift-warmup-script';
import { render as renMobility } from 'nxt-lift-mobility-script';

const GENERATORS: Record<string, (i: unknown) => string> = {
  iniciante: (i) => renBeginer(genBeginer(i as never)),
  'iniciante-lesao': (i) => renBeginerLesao(genBeginerLesao(i as never)),
  intermediario: (i) => renInter(genInter(i as never)),
  'intermediario-lesao': (i) => renInterLesao(genInterLesao(i as never)),
  avancado: (i) => renAdv(genAdv(i as never)),
  'avancado-lesao': (i) => renAdvLesao(genAdvLesao(i as never)),
};

export const scriptPort = {
  generateBase: (input: { nivel: string }) => GENERATORS[input.nivel](input),
  applyWarmup: (md: string) => renWarmup(md),
  applyMobility: (md: string, p: number) => renMobility(md, p),
};
