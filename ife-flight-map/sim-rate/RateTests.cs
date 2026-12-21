using System;
using System.Collections.Generic;
using IFE;
class RateTests {
    static int checks;
    static void Check(bool ok,string text){if(!ok)throw new Exception(text);checks++;}
    static bool Fail(bool up){throw new Exception("Unsolicited command");}
    static int Main(){
        try {
            var r=new Reset();
            Check(!r.Request(0),"offline");
            foreach(double start in new[]{0.0625,0.125,0.25,0.5,1,2,4,8,16,32,64,128}){
                r=new Reset();
                double rate=start;
                r.Sample(rate,0,Fail);
                Check(r.Request(30),"fresh sample");
                int sends=0;
                Func<bool,bool> change=up=>{sends++;rate*=up?2:0.5;return true;};
                for(int t=100;t<3000&&r.State==1;t+=250){
                    double before=rate;
                    r.Sample(before,t,change);
                    if(r.State==1) {
                        Check(r.Request(t+1),"duplicate click");
                        r.Sample(before,t+30,Fail);
                    }
                }
                Check(r.State==2&&rate==1&&sends==Math.Abs(Math.Log(start,2)),"return "+start);
            }
            r=new Reset();r.Sample(4,0,Fail);
            Check(!r.Request(4000),"stale");
            r.Sample(2,5000,Fail);r.Request(5001);r.Sample(2,5100,up=>false);
            Check(r.State==-1,"SDK refusal");
            r.Request(5101);r.Sample(2,5150,up=>true);r.Sample(2,8700,Fail);
            Check(r.State==-1,"no feedback, no retry");
            r.Sample(4,8800,Fail);r.Request(8810);r.Sample(4,8890,up=>true);r.Sample(8,9150,Fail);
            Check(r.State==-1,"manual reversal");
            r.Sample(0.7,10000,Fail);r.Request(10050);r.Sample(0.7,10100,Fail);
            Check(r.State==-1,"nonstandard factor");
            r.Sample(double.NaN,10500,Fail);Check(!r.Request(10505),"invalid");
            Console.WriteLine(checks+" rate checks passed");return 0;
        }catch(Exception e){Console.Error.WriteLine(e);return 1;}
    }
}