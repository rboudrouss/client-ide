#include <iostream>
#include <map>
#include <string>
#include <vector>

int main() {
  std::map<std::string, std::vector<int>> counts;
  for (int i = 0; i < 10; i++) counts[std::to_string(i % 3)].push_back(i);
  for (auto &[key, values] : counts) std::cout << key << ' ' << values.size() << '\n';
}
