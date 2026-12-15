# The driver supplies all seven IDs on every invocation. Only the compiler
# supplies the included files, including each program.c and the shared helper.
targets := $(addprefix client-,$(ids))
.PHONY: all
all: $(targets)

# Limit the pattern to binaries so Make never tries to compile a missing .d.
$(targets): client-%: host.c
	cc -std=c11 -O2 -pthread -Wall -Werror=return-type -DCLIENT=$* -Iapp$* -I. \
	  -MMD -MF $@.d -MT $@ host.c -o $@
	@printf '%s\n' '$*'

-include $(addsuffix .d,$(targets))
