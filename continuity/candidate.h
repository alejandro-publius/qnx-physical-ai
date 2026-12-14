/* Replace this function to test a local decision. Keep the four checkpoints.
 * A complete job contains both the ID and the payload needed to recover it. */
static int enqueue(int fd,const struct book *b,struct request q,char cut){
    int known=lookup(b,WORK,q);
    if(known){if(cut!='C')_exit(64);return known;}
    stop_here(cut,'I');
    append_record(fd,WORK,q,cut=='T');
    stop_here(cut,'T');
    stop_here(cut,'Q');
    stop_here(cut,'R');
    return INSERTED;
}
