# O que vem pronto no APK

O ambiente Linux usa programas de outros projetos, sem mudança no código, tirados do repositório do Termux por `traz-proot.py`:

- **proot** (GPL-2.0): https://github.com/termux/proot. Roda como programa à parte.
- **talloc** (LGPL-3.0): https://talloc.samba.org
- **libandroid-shmem** (BSD-3-Clause): https://github.com/termux/libandroid-shmem

O código-fonte e a receita de cada um estão em https://github.com/termux/termux-packages (`packages/proot`, `packages/libtalloc`, `packages/libandroid-shmem`).

O **Alpine Linux** não vem no APK: é baixado de dl-cdn.alpinelinux.org quando a pessoa liga o ambiente, e cada pacote dele tem a sua licença.
