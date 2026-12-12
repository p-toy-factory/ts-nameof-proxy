const { nameOf, pathStringOf } = require("ts-nameof-proxy");
const strictProxy = require("ts-nameof-proxy/strict");

exports.cjsResults = {
  destructuredName: nameOf((u) => u.profile.name),
  destructuredDefaultPathString: pathStringOf((u) => u.profile["it's"]),
  namespaceStrictPathString: strictProxy.pathStringOf((u) => u.profile["it's"]),
  directStrictPathStrings: require("ts-nameof-proxy/strict").pathStringsOf(
    (u) => (u.profile["a']['b"], u.profile["line\nbreak"]),
  ),
};
