"""
Retrains the Jarvis intent classifier on the expanded training_data.py dataset.
Keep this file in the same folder as training_data.py.
"""
import joblib
import os
import sys
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report
from sklearn.pipeline import Pipeline

from training_data import training_data

X = [t[0] for t in training_data]
y = [t[1] for t in training_data]

print(f"Loaded {len(training_data)} training examples across {len(set(y))} intents.\n")


def build_pipeline():
    return Pipeline([
        ('tfidf', TfidfVectorizer(ngram_range=(1, 3), lowercase=True, max_features=10000)),
        ('clf', LogisticRegression(C=5000.0, random_state=42, max_iter=5000, class_weight='balanced'))
    ])


# ---------------------------------------------------------------------------
# Held-out validation. Note: in the original script, massive_test_scenarios
# was a subset of training_data, so passing it only proves the model can
# reproduce examples it was already fit on, not that it generalizes. This
# split checks accuracy on phrasings the model has never seen.
# ---------------------------------------------------------------------------
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

holdout_pipeline = build_pipeline()
holdout_pipeline.fit(X_train, y_train)
y_pred = holdout_pipeline.predict(X_test)

print("Held-out validation (20% of data, never seen during fit):")
print(classification_report(y_test, y_pred))

# ---------------------------------------------------------------------------
# Final model: fit on ALL data, same as the original script
# ---------------------------------------------------------------------------
pipeline = build_pipeline()
print("Training final model on the full dataset...")
pipeline.fit(X, y)
print("Training complete.\n")

massive_test_scenarios = [
    ("restart the application, close browser and open instagram", "workflow_automation"),
    ("minimize all tabs and open chatgpt", "workflow_automation"),
    ("open notepad and write a coding in it", "workflow_automation"),
    ("close all apps and shutdown the system", "workflow_automation"),
    ("create a file named x.py and write a code for fibonacci series in it and save it in downloads path", "api_integration"),
    ("search the web for the best machine learning courses and open the top three links in new tabs", "knowledge_retrieval"),
    ("read the contents of the report.pdf file, extract all the tables, convert them to CSV format, and save them in the documents folder", "document_processing"),
    ("the app keeps freezing and throwing exceptions, please debug the logs", "exception_handling"),
    ("stop talking to me like a bot and get me a real person on the phone", "human_escalation"),
    ("run a deep analytics query on the customer database to find the churn rate", "analytics"),
    ("create a daily summary of all the exceptions thrown by the server and export it to a CSV file", "reporting")
]

all_passed = True
print("Evaluating Massive Complex Scenarios (sanity check on known phrasings):\n" + "-" * 50)
for text, expected in massive_test_scenarios:
    predicted = str(pipeline.predict([text])[0])
    probs = pipeline.predict_proba([text])[0]
    conf = max(probs)

    status = "PASS" if predicted == expected and conf >= 0.75 else "FAIL"
    if status == "FAIL":
        all_passed = False

    print(f"Input: '{text}'\nExpected: {expected} | Predicted: {predicted} (Conf: {conf:.2f}) -> {status}\n{'-'*50}")

if all_passed:
    print("\nSUCCESS! All massive complex scenarios passed with >= 75% confidence.")
    model_path = r"c:\Users\mineo\Downloads\Jarvis-The-Real-Assistant-master\Jarvis-The-Real-Assistant-master\jarvis-python\brain\model.joblib"
    try:
        model_dir = os.path.dirname(model_path)
        if model_dir and not os.path.isdir(model_dir):
            raise FileNotFoundError(f"Directory does not exist: {model_dir}")
        joblib.dump(pipeline, model_path)
        print(f"Model saved to: {model_path}")
    except Exception as e:
        fallback_path = os.path.join(os.getcwd(), "model.joblib")
        joblib.dump(pipeline, fallback_path)
        print(f"Could not save to {model_path} ({e}).")
        print(f"Saved to {fallback_path} instead.")
    sys.exit(0)
else:
    print("\nFAIL. Model failed to achieve >= 75% confidence on massive complex scenarios.")
    sys.exit(1)
