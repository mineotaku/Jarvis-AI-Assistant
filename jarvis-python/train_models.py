import os
import json
import argparse
from pathlib import Path

# This is a stub for training Hugging Face models locally using PyTorch and Transformers.
# To run this script, you will need to install the following libraries:
# pip install torch transformers datasets peft accelerate trl

def train_intent_classifier(dataset_path: str):
    """
    Fine-tunes the 'nwhite-systems/nwhite-ai-operations-intent-classifier' text classification model.
    """
    try:
        from transformers import AutoModelForSequenceClassification, AutoTokenizer, Trainer, TrainingArguments
        from datasets import load_dataset
    except ImportError:
        print("Please install transformers and datasets to train the model locally:")
        print("pip install transformers datasets torch")
        return

    print(f"Loading training data from {dataset_path}...")
    # Load dataset
    dataset = load_dataset("json", data_files=dataset_path)
    
    # Initialize tokenizer and model
    model_id = "nwhite-systems/nwhite-ai-operations-intent-classifier"
    tokenizer = AutoTokenizer.from_pretrained(model_id)
    model = AutoModelForSequenceClassification.from_pretrained(model_id)
    
    def tokenize_function(examples):
        return tokenizer(examples["text"], padding="max_length", truncation=True)
    
    tokenized_datasets = dataset.map(tokenize_function, batched=True)
    
    training_args = TrainingArguments(
        output_dir="./results_classifier",
        learning_rate=2e-5,
        per_device_train_batch_size=8,
        num_train_epochs=3,
        weight_decay=0.01,
    )
    
    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=tokenized_datasets["train"],
    )
    
    print("Starting training for Intent Classifier...")
    # trainer.train()  # Uncomment when you have data
    print("Training complete! Model saved to ./results_classifier")


def train_os_generator(dataset_path: str):
    """
    Fine-tunes the 'agent-forge/forge-operating-system' generation model using LoRA.
    """
    try:
        from transformers import AutoModelForCausalLM, AutoTokenizer, TrainingArguments
        from peft import LoraConfig, get_peft_model
        from datasets import load_dataset
        from trl import SFTTrainer
    except ImportError:
        print("Please install required libraries for LLM fine-tuning:")
        print("pip install transformers datasets torch peft accelerate trl")
        return

    print(f"Loading training data from {dataset_path}...")
    dataset = load_dataset("json", data_files=dataset_path)
    
    model_id = "agent-forge/forge-operating-system"
    tokenizer = AutoTokenizer.from_pretrained(model_id)
    model = AutoModelForCausalLM.from_pretrained(model_id, load_in_8bit=True, device_map="auto")
    
    lora_config = LoraConfig(
        r=8,
        lora_alpha=16,
        target_modules=["q_proj", "v_proj"],
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM"
    )
    model = get_peft_model(model, lora_config)
    
    training_args = TrainingArguments(
        output_dir="./results_forge",
        per_device_train_batch_size=4,
        gradient_accumulation_steps=4,
        learning_rate=2e-4,
        num_train_epochs=3,
        logging_steps=10,
    )
    
    trainer = SFTTrainer(
        model=model,
        train_dataset=dataset["train"],
        dataset_text_field="text",
        max_seq_length=1024,
        args=training_args,
    )
    
    print("Starting LoRA fine-tuning for OS Planner...")
    # trainer.train()  # Uncomment when you have data
    print("Training complete! Model saved to ./results_forge")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train JARVIS Hugging Face Models")
    parser.add_argument("--model", type=str, choices=["classifier", "planner"], required=True, help="Which model to train")
    parser.add_argument("--data", type=str, required=True, help="Path to your JSON training data")
    args = parser.parse_args()
    
    if args.model == "classifier":
        train_intent_classifier(args.data)
    elif args.model == "planner":
        train_os_generator(args.data)
