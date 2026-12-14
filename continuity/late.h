/* Intentional regression control. */
static int enqueue(int fd,const struct book *b,struct request q,char cut){
    return split_enqueue(fd,b,q,cut,0);
}
