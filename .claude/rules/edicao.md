# Edição de arquivos

Crie e edite arquivos somente com as suas ferramentas de edição (`Edit`, `Write` e, em notebooks, `NotebookEdit`). Nada de shell para isso: nem `sed -i`, nem `cat >`, `tee` ou heredoc, nem script em Python ou Node que reescreve o arquivo.

O shell continua valendo para o que não é editar: testes, build, `git` e comandos do projeto que geram arquivos, como `npm version`.
