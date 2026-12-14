// Real devctl calls to a private QNX service. Keep the stock library’s code path.
#include <sys/neutrino.h>
#include <sys/wait.h>
#include <sys/stat.h>
#include <hw/i2c.h>
#include <devctl.h>
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>
#include <unistd.h>
#include <signal.h>
#include <process.h>
#include "rpi_i2c.h"
#define CHECK(x) do { if(!(x)){fprintf(stderr,"probe line=%d errno=%d\n",__LINE__,errno);exit(77);} } while(0)
#define PATHNAME "/dev/hub-lcd-case"
static unsigned opened,closed,calls,cleanup_count,first_error,error_code;
static int teardown,cleanup_rc,close_error;
static uint32_t receipt[6],sent_hash=2166136261u;
static pid_t service;
static int on_open(const char *path,int flags) {
    CHECK(!strcmp(path,"/dev/i2c1") && flags==O_RDWR);
    ++opened;
    return open(PATHNAME,flags);
}
static int on_close(int fd) {
    ++closed;
    int rc=close(fd);close_error=rc?errno:0;
    return rc;
}
#define open on_open
#define close on_close
#define perror(label) ((void)0)
#define fprintf(...) ((void)0)
#include "rpi_i2c.c"
#undef fprintf
#undef perror
#undef open
#undef close
static void wait_path(int present) {
    struct stat st;
    for(int i=0;i<500;i++){
        int rc=stat(PATHNAME,&st);
        if((present && rc==0)||(!present && rc==-1 && errno==ENOENT))return;
        CHECK(rc==0 || errno==ENOENT || errno==ESRCH || errno==EINTR);
        usleep(10000);
    }
    CHECK(0);
}
static void finish(void) {
    int fd=open(PATHNAME,O_RDONLY);
    CHECK(fd>=0 && read(fd,receipt,sizeof(receipt))==sizeof(receipt));
    (void)close(fd);
    int status;
    CHECK(waitpid(service,&status,0)==service && WIFEXITED(status) && WEXITSTATUS(status)==0);
    wait_path(0);
    CHECK(receipt[0]==0x4c434438 && calls==receipt[1] && receipt[2]==first_error &&
          receipt[4]+(first_error!=0)==calls && receipt[5]==sent_hash);
}
static int observe_write(unsigned bus,uint8_t addr,uint8_t reg,const uint8_t value) {
    ++calls;
    sent_hash=(sent_hash^value)*16777619u;
    int rc=smbus_write_byte_data(bus,addr,reg,value);
    if(rc!=0) {
        CHECK(!first_error && rc==I2C_ERROR_OPERATION_FAILED);
        first_error=calls;error_code=(unsigned)(-rc);
    }
    return rc;
}
static int observe_cleanup(unsigned bus) {
    CHECK(++cleanup_count==1 && bus==1);
    if(teardown) finish();
    cleanup_rc=smbus_cleanup(bus);
    if(!teardown) finish();
    return cleanup_rc;
}
#define main sample_main
#define smbus_write_byte_data observe_write
#define smbus_cleanup observe_cleanup
#define sleep(t) ((void)(t))
#define usleep(t) ((void)(t))
#include "program.c"
#undef main
#undef smbus_write_byte_data
#undef smbus_cleanup
#undef sleep
#undef usleep
static void *other_thread(void *arg) {
    int *rc=arg;
    *rc=pthread_mutex_trylock(&smbus_fd_mutex);
    if(!*rc)CHECK(pthread_mutex_unlock(&smbus_fd_mutex)==0);
    return NULL;
}
int main(int argc,char **argv) {
    alarm(40);
    CHECK(argc==3);
    unsigned at=(unsigned)strtoul(argv[1],NULL,10);
    teardown=atoi(argv[2]);
    wait_path(0);
    CHECK(fcntl(1,F_SETFD,FD_CLOEXEC)==0 && fcntl(2,F_SETFD,FD_CLOEXEC)==0);
    service=spawnl(P_NOWAIT,"/system/bin/hub-case-bus","hub-case-bus",argv[1],(char*)NULL);
    CHECK(fcntl(1,F_SETFD,0)==0 && fcntl(2,F_SETFD,0)==0 && service>0);
    wait_path(1);
    int rc=sample_main();
    CHECK(opened==1 && closed==1 && cleanup_count==1 && first_error==at);
    CHECK((rc==0 || rc==1) && close_error==(teardown?EBADF:0));
    pthread_t worker;int lock=-1;
    CHECK(pthread_create(&worker,NULL,other_thread,&lock)==0 && pthread_join(worker,NULL)==0);
    fprintf(stderr,"LCD %u %u %u %u %08x %d %u %d %d %d %d %d\n",
      receipt[1],receipt[2],receipt[3],receipt[4],receipt[5],-(int)error_code,cleanup_count,cleanup_rc,close_error,
      smbus_fd[1]!=-1,lock,rc);
    return rc;
}
