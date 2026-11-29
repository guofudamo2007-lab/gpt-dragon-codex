using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

// A local reader for ONE identified chat. No Codex client, transport or write handle.
public sealed class DragonChatFollower : IDisposable
{
    public sealed class State {
        public readonly string Model, Effort, Activity;
        public readonly bool Available;
        internal State(string model, string effort, string activity, bool available) {
            Model=model; Effort=effort; Activity=activity; Available=available;
        }
    }
    readonly string file, threadId;
    readonly Thread worker;
    readonly ManualResetEvent stopped = new ManualResetEvent(false);
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength=2097152 };
    readonly byte[] buffer = new byte[65536];
    readonly MemoryStream line = new MemoryStream();
    volatile State current = new State("", "", "unknown", false);
    string model="", effort="", activity="idle", turn="";
    DateTime until=DateTime.MinValue, created;
    long offset;
    bool skip;

    public State Snapshot { get { return current; } }
    public DragonChatFollower(string file, string threadId) {
        this.file=file; this.threadId=Guid.Parse(threadId).ToString();
        if(!Path.GetFileName(file).EndsWith("-"+this.threadId+".jsonl",StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Chat ID does not match rollout filename");
        worker=new Thread(Loop){IsBackground=true,Name="Dragon current chat"};
        worker.Start();
    }
    static string Get(IDictionary<string,object> map,string key) {
        object value;
        return map!=null && map.TryGetValue(key,out value) ? value as string : null;
    }
    static IDictionary<string,object> Child(IDictionary<string,object> map,string key) {
        object value;
        return map!=null && map.TryGetValue(key,out value) ? value as IDictionary<string,object> : null;
    }
    void Settings(IDictionary<string,object> value,string effortKey) {
        if(value==null)return;
        model=Get(value,"model")??"";
        effort=Get(value,effortKey)??"";
    }
    void Consume() {
        string header=Encoding.UTF8.GetString(line.GetBuffer(),0,(int)Math.Min(400,line.Length));
        // Only deserialize envelope types that can carry a native transition.
        int p=header.IndexOf("\"payload\"",StringComparison.Ordinal);
        if(p>=0){
            string prefix=header.Substring(0,p);
            if(prefix.Contains("\"type\"") && !prefix.Contains("\"event_msg\"") && !prefix.Contains("\"turn_context\""))return;
        }
        string text=Encoding.UTF8.GetString(line.GetBuffer(),0,(int)line.Length);
        var record=json.DeserializeObject(text) as IDictionary<string,object>;
        var payload=Child(record,"payload");
        string type=Get(record,"type");
        if(type=="turn_context"){
            if(turn=="" || turn==Get(payload,"turn_id"))Settings(payload,"effort");
            return;
        }
        if(type!="event_msg")return;
        string id=Get(payload,"turn_id")??"";
        switch(Get(payload,"type")){
            case "thread_settings_applied":
                if(Get(payload,"thread_id")==threadId)Settings(Child(payload,"thread_settings"),"reasoning_effort");
                break;
            case "task_started":
                turn=id; activity="running"; until=DateTime.MinValue; break;
            case "task_complete":
            case "turn_aborted":
            case "task_failed":
                if(id!="" && id!=turn)return;
                string kind=Get(payload,"type");
                activity=kind=="task_complete"?"completed":kind=="turn_aborted"?"interrupted":"failed";
                DateTime stamp;
                until=DateTime.TryParse(Get(record,"timestamp"),null,System.Globalization.DateTimeStyles.RoundtripKind,out stamp)
                    ?stamp.ToUniversalTime().AddSeconds(5):DateTime.UtcNow.AddSeconds(5);
                break;
        }
    }
    void ReadChanges(){
        var info=new FileInfo(file);
        if(!info.Exists)throw new FileNotFoundException();
        if(created!=info.CreationTimeUtc || info.Length<offset){
            created=info.CreationTimeUtc;offset=0;line.SetLength(0);skip=false;
            model=effort=turn="";activity="idle";until=DateTime.MinValue;
        }
        if(info.Length==offset)return;
        using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
            stream.Position=offset;
            int count;
            while(!stopped.WaitOne(0) && (count=stream.Read(buffer,0,buffer.Length))>0){
                for(int start=0;start<count;){
                    int end=Array.IndexOf(buffer,(byte)10,start,count-start);
                    int length=(end<0?count:end)-start;
                    if(line.Length+length>json.MaxJsonLength)skip=true;
                    if(!skip)line.Write(buffer,start,length);
                    if(end<0)break;
                    if(!skip && line.Length>0){
                        try{Consume();}catch(ArgumentException){}catch(InvalidOperationException){}
                    }
                    line.SetLength(0);skip=false;start=end+1;
                }
                offset=stream.Position;
            }
        }
    }
    void Loop(){
        do{
            bool available=true;
            try{ReadChanges();}catch(IOException){available=false;}catch(UnauthorizedAccessException){available=false;}
            if(until!=DateTime.MinValue && DateTime.UtcNow>=until){activity="idle";until=DateTime.MinValue;}
            current=new State(model,effort,available?activity:"unknown",available);
        }while(!stopped.WaitOne(180));
    }
    public void Dispose(){stopped.Set();worker.Join();line.Dispose();stopped.Dispose();}
}
