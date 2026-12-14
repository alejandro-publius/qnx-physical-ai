import { addressCases, addressHead, addressHash, addressScore } from './address.mjs';

// The eight properties are public. Keep the selected case, then minimize the
// number of additional examples with dynamic programming over 256 masks.
export const purposes=['unchanged decimal','explicit hexadecimal','padded decimal',
  'octal reinterpretation','partial conversion','padded bus','malformed input','valid bus'];
export function coverage(index,study) {
  const [flag,token,want]=study.cases[index];
  const [before,after,fix]=study.rows.map(row=>row.values[index]);
  const regression=before===want && after!==want && fix===want;
  const padding=flag==='-a' && /^0\d\d$/.test(token);
  return [
    flag==='-a' && /^[1-9]\d*$/.test(token) && before===want && after===want,
    token.startsWith('0x') && before!==want && after===want && want!==null,
    padding && regression,
    padding && regression && /^0[0-7]+$/.test(token),
    regression && /^0\d*[89]\d*$/.test(token),
    flag==='-b' && regression,
    want===null && fix===null && after!==null,
    flag==='-b' && after===want && before===want && want>0,
  ].reduce((mask,yes,i)=>yes?mask|(1<<i):mask,0);
}

export function reduceReview(study,selected) {
  if(!Number.isInteger(selected)||!study.cases[selected]) throw Error('Choose a recorded case.');
  const end=(1<<purposes.length)-1, best=new Map([[coverage(selected,study),[selected]]]);
  const other=study.cases.map((_,i)=>i).filter(i=>i!==selected);
  // Prefer the same numeric address across formats when lengths tie.
  const value=study.cases[selected][2]??65;
  const priority=i=>study.cases[i][2]===value?0:study.cases[i][2]===65?1:2;
  other.sort((a,b)=>priority(a)-priority(b)||a-b);
  for(const i of other){
    const mask=coverage(i,study);
    if(!mask) continue;
    for(const [seen,path] of [...best]){
      const union=seen|mask;
      if(!best.has(union)||best.get(union).length>path.length+1) best.set(union,[...path,i]);
    }
  }
  const path=best.get(end);
  if(!path) throw Error('The recording cannot cover every review property.');
  return path.map(i=>({index:i,roles:purposes.filter((_,bit)=>coverage(i,study)&(1<<bit))}));
}

export async function reviewSpec(study,selected){
  const cases=addressCases();
  const checks=reduceReview(study,selected).map(({index,roles})=>{
    const [flag,input,expected]=cases[index];
    return {index,flag,input,expected,roles};
  });
  return {schema:'qnx-hub/options-review/1',revision:addressHead,contract:await addressHash(cases),selected,checks};
}

export async function validateReviewSpec(study,spec) {
  const rebuilt=await reviewSpec(study,spec.selected);
  if(JSON.stringify(spec)!==JSON.stringify(rebuilt)) throw Error('Review case list or expected values changed.');
  return rebuilt.checks;
}

export async function checkSpec(study,spec,answers) {
  const checks=await validateReviewSpec(study,spec);
  if(Array.isArray(answers) && answers.length===checks.length) {
    const failures=[];
    checks.forEach((r,i)=>{
      const n=answers[i];
      if(n!==null && (!Number.isInteger(n)||n<0||n>2147483647))
        throw Error('Use an integer result or null for a rejected input.');
      if(n!==r.expected)failures.push(r);
    });
    return failures;
  }
  addressScore(answers);
  return checks.filter(r=>answers[r.index]!==r.expected);
}

export function reviewNote(study,selected){
  const chosen=reduceReview(study,selected);
  const format=v=>v===null?'reject':String(v);
  const sample=chosen.map(({index})=>{
    const [flag,text,expected]=study.cases[index];
    return '| '+[flag+' '+text,...study.rows.map(r=>format(r.values[index])),format(expected)].join(' | ')+' |';
  });
  const source='https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/11';
  const lines=['# PCA9685 option review','',
    'Source [QNX sample PR #11]('+source+') at '+addressHead+'.','',
    'Should leading zeroes preserve decimal meaning? I tested this rule with a stand-in for the hardware driver. Hexadecimal values need a 0x or 0X prefix. Invalid strings should be rejected in full.','',
    'The proposal corrects '+study.repaired.length+' cases and changes '+study.lost.length+' previously matching cases. The suggested follow-up matches all '+study.cases.length+' cases under this rule.','',
    '| Input | Original | Proposal | Follow-up | Expected |','| --- | ---: | ---: | ---: | ---: |',...sample,'',
    'These are host observations. The first row is the selected example. The remaining rows complete coverage of the eight stated properties. A hardware test is still needed to make claims about the device.',''];
  for(const r of study.runs){
    if(!r.native) continue;
    lines.push('- QNX '+r.native.release+' x86_64 under QEMU recorded '+r.comparison.matched+' of '+r.comparison.compared+
      ' observations identical to the host. Capture SHA-256 '+r.digest+'.');
  }
  return [...lines,'','Run the complete trial with node trial.mjs from the extracted review kit. The patch is in decimal.patch. This review is local and has not been submitted.',''].join('\n');
}

// Only the fixed input contract enters C literals. The selection contributes
// validated integer indices. The browser never receives the developer's code.
export function parserCCheck(study, selected) {
  const cases=addressCases();
  const short=reduceReview(study,selected).map(c=>c.index);
  const table=cases.map(([flag,text,want])=>'  {"'+flag+'", "'+text+'", '+(want??-1)+'},').join('\n');
  return String.raw`/* QNX Hub | PCA9685 option check | C11
 * Review of ${addressHead}. Input syntax only.
 * Quick run: cc -std=c11 hub_check.c -o check && ./check
 * Full run: ./check --full > answers.json
 * Add -DHUB_EXAMPLE_BASE0 to illustrate automatic base selection.
 * Add -DHUB_EXTERNAL and link your own hub_parse instead of the examples.
 * Return 1 and write a nonnegative int to accept, 0 to reject.
 * Keep your adapter free of device I/O and send any logs to stderr.
 * Exit code 0 means all matched, 1 means mismatch, 2 means invalid run.
 */
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <limits.h>
#include <string.h>

#if defined(HUB_EXTERNAL) && defined(HUB_EXAMPLE_BASE0)
#error Choose one parser
#endif
#ifdef HUB_EXTERNAL
#define HUB_MODE "linked parser"
extern int hub_parse(const char *flag, const char *input, int *out);
#else
#ifdef HUB_EXAMPLE_BASE0
#define HUB_MODE "example with automatic base selection"
#else
#define HUB_MODE "example with decimal padding"
#endif
static int hub_parse(const char *flag, const char *input, int *out) {
  (void)flag;
#ifdef HUB_EXAMPLE_BASE0
  *out = (int)strtol(input, NULL, 0);
  return 1;
#else
  if (input[0] < '0' || input[0] > '9') return 0;
  int hex = input[0] == '0' && (input[1] == 'x' || input[1] == 'X');
  char *end = NULL;
  errno = 0;
  long n = strtol(input, &end, hex ? 16 : 10);
  if (errno || end == input || *end || n < 0 || n > INT_MAX) return 0;
  *out = (int)n;
  return 1;
#endif
}
#endif

struct hub_case { const char *flag, *token; int expected; };
static const struct hub_case cases[] = {
${table}
};
static const size_t quick[] = { ${short.join(', ')} };
int main(int argc, char **argv) {
  int full = argc == 2 && strcmp(argv[1], "--full") == 0;
  if (argc != 1 && !full) {
    fprintf(stderr, "Usage: %s [--full]\n", argv[0]);
    return 2;
  }
  int actual[sizeof cases / sizeof cases[0]];
  size_t count = full ? sizeof cases / sizeof cases[0] : sizeof quick / sizeof quick[0];
  size_t errors = 0;
  for (size_t i = 0; i < count; ++i) {
    const struct hub_case *c = &cases[full ? i : quick[i]];
    int value = -1;
    int ok = hub_parse(c->flag, c->token, &value);
    if ((ok != 1 && ok != 0) || (ok == 1 && value < 0)) {
      fprintf(stderr, "Invalid adapter result at %s %s\n", c->flag, c->token);
      return 2;
    }
    actual[i] = ok ? value : -1;
    if (actual[i] != c->expected) {
      if (++errors <= 8) {
        fprintf(stderr, "%s %s expected ", c->flag, c->token);
        if (c->expected < 0) fputs("rejection", stderr);
        else fprintf(stderr, "%d", c->expected);
        if (actual[i] < 0) fputs(", got rejection\n", stderr);
        else fprintf(stderr, ", got %d\n", actual[i]);
      }
    }
  }
  fprintf(stderr, "%s | %zu/%zu matched | %zu mismatches\n", HUB_MODE, count-errors, count, errors);
  putchar('[');
  for (size_t i = 0; i < count; ++i) {
    if (i) putchar(',');
    if (actual[i] < 0) fputs("null", stdout);
    else printf("%d", actual[i]);
  }
  puts("]");
  if (fflush(stdout) || ferror(stdout)) return 2;
  return errors ? 1 : 0;
}
`;
}

