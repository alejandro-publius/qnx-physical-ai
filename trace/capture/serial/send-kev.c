/* Encode a completed trace from this disposable guest over its serial console.
 * FNV checks accidental damage on the serial link. SHA-256 is stored by the host. */
#include <stdio.h>
#include <stdint.h>
#include <inttypes.h>
int main(int argc,char **argv){
  if(argc!=2)return 2;
  FILE *f=fopen(argv[1],"rb");if(!f){perror("trace open");return 2;}
  unsigned char buf[96];static const char digits[]="0123456789abcdef";
  char out[193];size_t n;unsigned bytes=0;
  uint32_t digest=UINT32_C(2166136261);
  while((n=fread(buf,1,sizeof buf,f))>0){
    if(bytes+n>4194304u)return 3;
    for(size_t i=0;i<n;i++){
      digest=(digest^buf[i])*UINT32_C(16777619);
      out[2*i]=digits[buf[i]>>4];out[2*i+1]=digits[buf[i]&15];
    }
    out[2*n]=0;
    if(printf("K%08x %s\n",bytes,out)<0)return 4;
    bytes+=(unsigned)n;
  }
  if(!bytes||ferror(f)||fclose(f))return 2;
  printf("KEND %u %08" PRIx32 "\n",bytes,digest);
  return fflush(stdout)==0&&!ferror(stdout)?0:4;
}
