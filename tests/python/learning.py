import numpy as np
from sklearn.cluster import DBSCAN, KMeans
from sklearn.datasets import load_digits, load_iris, make_regression
from sklearn.decomposition import PCA
from sklearn.ensemble import GradientBoostingClassifier, HistGradientBoostingRegressor, RandomForestClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import Lasso, LogisticRegression, SGDClassifier
from sklearn.manifold import TSNE
from sklearn.metrics import accuracy_score, confusion_matrix
from sklearn.model_selection import cross_val_score, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC, LinearSVC
from sklearn.tree import DecisionTreeClassifier, export_text


def show(name, values):
    print(name, np.array2string(np.asarray(values) + 0.0, precision=3, suppress_small=True))


flowers, kinds = load_iris(return_X_y=True)
for model in LogisticRegression(), SVC(), LinearSVC(random_state=0), KNeighborsClassifier(), SGDClassifier(random_state=0), GradientBoostingClassifier(n_estimators=10, random_state=0):
    show(type(model).__name__, cross_val_score(make_pipeline(StandardScaler(), model), flowers, kinds))
show('PCA', np.abs(PCA(2).fit(flowers).components_))
show('KMeans', np.sort(np.bincount(KMeans(3, n_init=3, random_state=0).fit_predict(flowers))))
show('DBSCAN', np.bincount(DBSCAN().fit_predict(flowers) + 1))
print(export_text(DecisionTreeClassifier(max_depth=2, random_state=0).fit(flowers, kinds)))

digits, numbers = load_digits(return_X_y=True)
known, unknown, answers, expected = train_test_split(digits, numbers, random_state=0)
forest = RandomForestClassifier(20, random_state=0, n_jobs=2).fit(known, answers)
show('forest', accuracy_score(expected, forest.predict(unknown)))
print(confusion_matrix(expected, forest.predict(unknown)))
print('TSNE', TSNE(random_state=0, max_iter=250).fit_transform(digits[:100]).shape)

inputs, outputs = make_regression(300, 10, n_informative=3, random_state=0)
show('Lasso', Lasso().fit(inputs, outputs).coef_)
show('boosting', HistGradientBoostingRegressor(max_iter=20, random_state=0).fit(inputs, outputs).score(inputs, outputs))
show('words', TfidfVectorizer().fit_transform(['a wasm module', 'a shared module', 'a wasm thread']).toarray())
