/*
 * QNX 8 source sample for the matcher. Clients have a connection ID.
 * One server thread calls mailbox_receive() with its channel ID and an
 * initialized reading. Pulses update the reading, requests fetch it.
 */
#include <errno.h>
#include <sys/neutrino.h>

enum { UPDATE = _PULSE_CODE_MINAVAIL, FETCH = 1 };

int mailbox_update(int coid, int reading)
{
    return MsgSendPulse(coid, -1, UPDATE, reading);
}

long mailbox_fetch(int coid, int *reading)
{
    const int op = FETCH;
    return MsgSend(coid, &op, sizeof op, reading, sizeof *reading);
}

int mailbox_receive(int chid, int *latest)
{
    union {
        struct _pulse pulse;
        int op;
    } request;
    struct _msg_info info;
    rcvid_t id = MsgReceive(chid, &request, sizeof request, &info);

    if (id == -1)
        return -1;
    if (id == 0) {
        if (request.pulse.code == UPDATE)
            *latest = request.pulse.value.sival_int;
        return 0;  /* Pulses have no reply. */
    }

    if (info.msglen != (int)sizeof request.op || info.srcmsglen != info.msglen ||
        info.dstmsglen < (int)sizeof *latest || request.op != FETCH)
        return MsgError(id, EINVAL);
    return MsgReply(id, EOK, latest, sizeof *latest);
}
