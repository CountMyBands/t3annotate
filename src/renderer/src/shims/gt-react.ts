// T3 Code's components translate strings with gt-react. T3 Annotate is English-only,
// so this stand-in returns strings unchanged.
type Vars = Record<string, unknown>;

const format = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match)) : text;

export function useGT() {
  return (text: string, vars?: Vars) => format(text, vars);
}

export function msg(text: string, vars?: Vars) {
  return format(text, vars);
}
