// macOS: runs a program so that the program itself, not the companion's node,
// answers for its privacy checks (files, microphone, other apps' data).
// It replaces itself with the program, so the process id stays the same.
// The responsibility call is private to macOS; terminal apps use it for the same purpose.
#include <spawn.h>
#include <stdio.h>
#include <string.h>

extern char **environ;
int responsibility_spawnattrs_setdisclaim(posix_spawnattr_t *attrs, int disclaim);

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: disclaim program [args...]\n");
    return 64;
  }
  posix_spawnattr_t attrs;
  posix_spawnattr_init(&attrs);
  posix_spawnattr_setflags(&attrs, POSIX_SPAWN_SETEXEC);
  responsibility_spawnattrs_setdisclaim(&attrs, 1);
  int err = posix_spawnp(NULL, argv[1], NULL, &attrs, argv + 1, environ);
  fprintf(stderr, "disclaim: %s: %s\n", argv[1], strerror(err));
  return 127;
}
